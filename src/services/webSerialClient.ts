import { BoardType, ESPTelemetry, SensorNode } from '../types';

export interface SerialPortMetadata {
  usbVendorId?: number;
  usbProductId?: number;
  label: string;
  isStm32Likely: boolean;
}

function describeUsbPort(info: { usbVendorId?: number; usbProductId?: number }): SerialPortMetadata {
  const vid = info?.usbVendorId;
  const pid = info?.usbProductId;

  if (vid === 0x0483) {
    return {
      usbVendorId: vid,
      usbProductId: pid,
      label: 'ST-Link VCP (STM32)',
      isStm32Likely: true,
    };
  }
  if (vid === 0x10c4) {
    return {
      usbVendorId: vid,
      usbProductId: pid,
      label: 'CP210x USB-UART',
      isStm32Likely: false,
    };
  }
  if (vid === 0x1a86) {
    return {
      usbVendorId: vid,
      usbProductId: pid,
      label: 'CH340 USB-Serial',
      isStm32Likely: false,
    };
  }
  if (vid === 0x0403) {
    return {
      usbVendorId: vid,
      usbProductId: pid,
      label: 'FTDI USB-UART',
      isStm32Likely: false,
    };
  }

  return {
    usbVendorId: vid,
    usbProductId: pid,
    label: 'USB Serial (115200)',
    isStm32Likely: false,
  };
}

export class WebSerialClient {
  private port: any = null;
  private reader: any = null;
  private readableClosed: Promise<void> | null = null;
  private isReading: boolean = false;
  private lineBuffer: string = '';
  private currentThreshold: number = 3200;
  private onRawLineCallback: ((line: string) => void) | null = null;
  private portMetadata: SerialPortMetadata = {
    label: 'USB Serial (115200)',
    isStm32Likely: false,
  };

  private s1Window: number[] = [];
  private s2Window: number[] = [];

  private getMedian(arr: number[]): number {
    if (arr.length === 0) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  private filterSample(window: number[], val: number): number {
    window.push(val);
    if (window.length > 5) window.shift();
    return this.getMedian(window);
  }

  public async sendCommand(cmd: string): Promise<void> {
    if (!this.port || !this.port.writable) return;
    try {
      const encoder = new TextEncoder();
      const writer = this.port.writable.getWriter();
      await writer.write(encoder.encode(cmd + '\n'));
      writer.releaseLock();
    } catch (err) {
      console.warn('Failed to send serial command:', err);
    }
  }

  public async testBuzzer(): Promise<void> {
    await this.sendCommand('TEST_BUZZER');
  }

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  public setOnRawLine(callback: ((line: string) => void) | null) {
    this.onRawLineCallback = callback;
  }

  public setThreshold(threshold: number) {
    this.currentThreshold = threshold;
  }

  public getPortMetadata(): SerialPortMetadata {
    return this.portMetadata;
  }

  public async connect(
    onTelemetry: (data: ESPTelemetry) => void,
    onStatusChange: (connected: boolean) => void,
    threshold: number = 3200,
    onRawLine?: (line: string) => void
  ): Promise<SerialPortMetadata> {
    if (!this.isSupported()) {
      throw new Error('Web Serial API is not supported in this browser. Please use Chrome or Edge.');
    }

    if (this.isReading || this.port) {
      await this.disconnect();
    }

    this.currentThreshold = threshold;
    if (onRawLine) {
      this.onRawLineCallback = onRawLine;
    }

    try {
      this.port = await (navigator as any).serial.requestPort();
      const rawInfo = typeof this.port.getInfo === 'function' ? this.port.getInfo() : {};
      this.portMetadata = describeUsbPort(rawInfo);

      await this.port.open({ baudRate: 115200 });
      this.isReading = true;
      onStatusChange(true);

      const textDecoder = new TextDecoderStream();
      this.readableClosed = this.port.readable.pipeTo(textDecoder.writable);
      this.reader = textDecoder.readable.getReader();

      this.readLoop(onTelemetry, onStatusChange);
      return this.portMetadata;
    } catch (err) {
      await this.disconnect();
      onStatusChange(false);
      throw err;
    }
  }

  private async readLoop(
    onTelemetry: (data: ESPTelemetry) => void,
    onStatusChange: (connected: boolean) => void
  ): Promise<void> {
    try {
      while (this.isReading && this.reader) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) {
          this.lineBuffer += value;
          const lines = this.lineBuffer.split(/\r?\n/);
          this.lineBuffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed) {
              if (this.onRawLineCallback) {
                this.onRawLineCallback(trimmed);
              }
              const parsed = this.parseLine(trimmed, this.currentThreshold);
              if (parsed) {
                onTelemetry(parsed);
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn('Serial read loop ended:', err);
      onStatusChange(false);
    } finally {
      this.isReading = false;
    }
  }

  public parseLine(line: string, threshold: number): ESPTelemetry | null {
    if (!line) return null;
    const clean = line.trim();

    // Pattern 0A: Explicit Single-Sensor Telemetry (v4.1+):
    // MQ2_S1,currentAdc,adcMv,volt,alarmState,baseline,deltaSurge,threshold[,fanState,fanMode]
    if (clean.startsWith('MQ2_S1,') || clean.includes('MQ2_S1,')) {
      try {
        const markerIdx = clean.indexOf('MQ2_S1,');
        const parts = clean.substring(markerIdx).split(',').map((p) => p.trim());
        if (parts.length >= 4) {
          const raw1 = parseInt(parts[1], 10);
          const adcMv1 = parseInt(parts[2], 10);
          const volt1 = parseFloat(parts[3]);
          if (!isNaN(raw1) && raw1 >= 0 && raw1 <= 4095) {
            const smooth1 = this.filterSample(this.s1Window, raw1);
            const hwAlarm = parts.length >= 5 ? parts[4] === '1' : null;
            const baseHw = parts.length >= 6 ? parseInt(parts[5], 10) : 650;
            const deltaHw = parts.length >= 7 ? parseInt(parts[6], 10) : Math.max(0, smooth1 - baseHw);
            const threshHw = parts.length >= 8 ? parseInt(parts[7], 10) : threshold;
            const fanHw = parts.length >= 9 ? parts[8] === '1' : undefined;
            const fanModeHw = parts.length >= 10 ? parseInt(parts[9], 10) : undefined;

            const isAlarm = hwAlarm !== null ? hwAlarm : (smooth1 >= threshHw || deltaHw >= 600);
            const sensor1: SensorNode = {
              id: 's1',
              name: 'MQ-2 Gas Sensor',
              location: 'Active Gas Monitoring Zone',
              pin: 34,
              adc: smooth1,
              baseline: baseHw,
              deltaAdc: deltaHw,
              adcVoltage_mV: adcMv1,
              pinVoltage: Number((adcMv1 / 1000).toFixed(2)),
              sensorVoltage: volt1,
              threshold: threshHw,
              thresholdLow: Math.max(100, threshHw - 200),
              alarm: isAlarm,
              status: isAlarm ? 'critical' : deltaHw > 250 ? 'warning' : 'normal',
            };

            return {
              adc: smooth1,
              threshold: threshHw,
              thresholdLow: Math.max(100, threshHw - 200),
              alarm: isAlarm,
              ready: true,
              board: 'esp32',
              pinVoltage: sensor1.pinVoltage,
              sensorVoltage: sensor1.sensorVoltage,
              sensors: [sensor1],
              sensor1,
              green_led: !isAlarm,
              red_led: isAlarm,
              buzzer: isAlarm,
              fan: fanHw ?? isAlarm,
              fanMode: fanModeHw,
            };
          }
        }
      } catch (err) {
        console.warn('Failed to parse MQ2_S1 line:', err);
      }
    }

    // Pattern 0B: Legacy CSV telemetry (MQ2_DATA,...)
    // Dual sensor has 7+ fields with float voltage in parts[6] (e.g. "0.92") or 10+ fields.
    // Single sensor has 4 fields OR 8 fields (v4.0) with integer delta in parts[6].
    if (clean.startsWith('MQ2_DATA,') || clean.includes('MQ2_DATA,')) {
      try {
        const markerIdx = clean.indexOf('MQ2_DATA,');
        const csvPart = clean.substring(markerIdx);
        const parts = csvPart.split(',').map((p) => p.trim());
        const isDualCsv =
          parts.length >= 10 ||
          (parts.length >= 7 && parts[6].includes('.'));

        if (isDualCsv) {
          // Dual Sensor Payload
          // Format: MQ2_DATA,raw1,adcMv1,volt1,raw2,adcMv2,volt2[,alarmState,delta1,delta2,baseline1,baseline2]
          const raw1 = parseInt(parts[1], 10);
          const adcMv1 = parseInt(parts[2], 10);
          const volt1 = parseFloat(parts[3]);

          const raw2 = parseInt(parts[4], 10);
          const adcMv2 = parseInt(parts[5], 10);
          const volt2 = parseFloat(parts[6]);

          const hwAlarm = parts.length >= 8 ? parts[7] === '1' : null;
          const delta1Hw = parts.length >= 10 ? parseInt(parts[8], 10) : undefined;
          const delta2Hw = parts.length >= 10 ? parseInt(parts[9], 10) : undefined;
          const base1Hw = parts.length >= 12 ? parseInt(parts[10], 10) : undefined;
          const base2Hw = parts.length >= 12 ? parseInt(parts[11], 10) : undefined;

          if (!isNaN(raw1) && !isNaN(raw2)) {
            const smooth1 = this.filterSample(this.s1Window, raw1);
            const smooth2 = this.filterSample(this.s2Window, raw2);

            // Clean-air differential surge alarm check (+450 ADC counts surge or absolute cap)
            const surge1 = delta1Hw !== undefined ? delta1Hw : Math.max(0, smooth1 - (base1Hw ?? 480));
            const surge2 = delta2Hw !== undefined ? delta2Hw : Math.max(0, smooth2 - (base2Hw ?? 1060));

            const isAlarm1 = hwAlarm !== null ? (hwAlarm && surge1 >= surge2) : (smooth1 >= threshold || surge1 >= 450);
            const isAlarm2 = hwAlarm !== null ? (hwAlarm && surge2 > surge1) : (smooth2 >= threshold || surge2 >= 450);
            const isAlarm = hwAlarm !== null ? hwAlarm : (isAlarm1 || isAlarm2);

            const sensor1: SensorNode = {
              id: 's1',
              name: 'Sensor 1 (Kitchen)',
              location: 'Kitchen / Cooking Area',
              pin: 34,
              adc: smooth1,
              baseline: base1Hw ?? 480,
              deltaAdc: surge1,
              adcVoltage_mV: adcMv1,
              pinVoltage: Number((adcMv1 / 1000).toFixed(2)),
              sensorVoltage: volt1,
              threshold,
              thresholdLow: Math.max(100, threshold - 150),
              alarm: isAlarm1,
              status: isAlarm1 ? 'critical' : surge1 > 200 ? 'warning' : 'normal',
            };

            const sensor2: SensorNode = {
              id: 's2',
              name: 'Sensor 2 (Living Room)',
              location: 'Living Room / Cylinder Storage',
              pin: 35,
              adc: smooth2,
              baseline: base2Hw ?? 1060,
              deltaAdc: surge2,
              adcVoltage_mV: adcMv2,
              pinVoltage: Number((adcMv2 / 1000).toFixed(2)),
              sensorVoltage: volt2,
              threshold,
              thresholdLow: Math.max(100, threshold - 150),
              alarm: isAlarm2,
              status: isAlarm2 ? 'critical' : surge2 > 200 ? 'warning' : 'normal',
            };

            return {
              adc: Math.max(smooth1, smooth2),
              threshold,
              thresholdLow: Math.max(100, threshold - 150),
              alarm: isAlarm,
              ready: true,
              board: 'esp32',
              pinVoltage: sensor1.pinVoltage,
              sensorVoltage: sensor1.sensorVoltage,
              sensors: [sensor1, sensor2],
              sensor1,
              sensor2,
              green_led: !isAlarm,
              red_led: isAlarm,
              buzzer: isAlarm,
            };
          }
        } else if (parts.length >= 4) {
          // Single Sensor Payload: MQ2_DATA,currentAdc,adcMv,volt[,alarmState,baseline,deltaSurge,threshold]
          const raw1 = parseInt(parts[1], 10);
          const adcMv1 = parseInt(parts[2], 10);
          const volt1 = parseFloat(parts[3]);

          if (!isNaN(raw1) && raw1 >= 0 && raw1 <= 4095) {
            const smooth1 = this.filterSample(this.s1Window, raw1);
            const hwAlarm = parts.length >= 5 ? parts[4] === '1' : null;
            const baseHw = parts.length >= 6 ? parseInt(parts[5], 10) : 650;
            const deltaHw = parts.length >= 7 ? parseInt(parts[6], 10) : Math.max(0, smooth1 - baseHw);
            const threshHw = parts.length >= 8 ? parseInt(parts[7], 10) : threshold;

            const isAlarm = hwAlarm !== null ? hwAlarm : (smooth1 >= threshHw || deltaHw >= 600);

            const sensor1: SensorNode = {
              id: 's1',
              name: 'MQ-2 Gas Sensor',
              location: 'Active Gas Monitoring Zone',
              pin: 34,
              adc: smooth1,
              baseline: baseHw,
              deltaAdc: deltaHw,
              adcVoltage_mV: adcMv1,
              pinVoltage: Number((adcMv1 / 1000).toFixed(2)),
              sensorVoltage: volt1,
              threshold: threshHw,
              thresholdLow: Math.max(100, threshHw - 200),
              alarm: isAlarm,
              status: isAlarm ? 'critical' : deltaHw > 250 ? 'warning' : 'normal',
            };

            return {
              adc: smooth1,
              threshold: threshHw,
              thresholdLow: Math.max(100, threshHw - 200),
              alarm: isAlarm,
              ready: true,
              board: 'esp32',
              pinVoltage: sensor1.pinVoltage,
              sensorVoltage: sensor1.sensorVoltage,
              sensors: [sensor1],
              sensor1,
              green_led: !isAlarm,
              red_led: isAlarm,
              buzzer: isAlarm,
            };
          }
        }
      } catch (err) {
        console.warn('Failed to parse MQ2_DATA line:', err);
      }
    }

    // Pattern 1: JSON Payload: {"adc": 516, ...} or {"sensors": [...]}
    if (clean.startsWith('{') && clean.endsWith('}')) {
      try {
        const json = JSON.parse(clean);

        // Check if multi-sensor array is present
        if (Array.isArray(json.sensors) && json.sensors.length > 0) {
          const sensors: SensorNode[] = json.sensors.map((s: any, idx: number) => {
            const sAdc = typeof s.adc === 'number' ? Math.round(s.adc) : 0;
            const sThreshold = typeof s.threshold === 'number' ? s.threshold : threshold;
            const sAlarm = typeof s.alarm === 'boolean' ? s.alarm : sAdc >= sThreshold;
            return {
              id: s.id || `s${idx + 1}`,
              name: s.name || `Sensor ${idx + 1}`,
              location: s.location || (idx === 0 ? 'Kitchen Area' : 'Living Room'),
              pin: s.pin || (idx === 0 ? 34 : 35),
              adc: sAdc,
              adcVoltage_mV: s.adcVoltage_mV,
              pinVoltage: s.pinVoltage ?? Number(((sAdc / 4095) * 3.3).toFixed(2)),
              sensorVoltage: s.sensorVoltage,
              threshold: sThreshold,
              thresholdLow: s.thresholdLow || Math.max(100, sThreshold - 150),
              alarm: sAlarm,
              status: sAlarm ? 'critical' : sAdc > sThreshold - 400 ? 'warning' : 'normal',
            };
          });

          const primaryAdc = Math.max(...sensors.map((s) => s.adc));
          const isAlarm = sensors.some((s) => s.alarm);
          return {
            adc: primaryAdc,
            threshold,
            thresholdLow: Math.max(100, threshold - 150),
            alarm: isAlarm,
            ready: json.ready !== false,
            board: json.board || 'esp32',
            sensors,
            sensor1: sensors[0],
            sensor2: sensors[1],
            green_led: json.green_led ?? !isAlarm,
            red_led: json.red_led ?? isAlarm,
            buzzer: json.buzzer ?? isAlarm,
          };
        }

        const rawAdc =
          typeof json.adc === 'number'
            ? json.adc
            : typeof json.val === 'number'
            ? json.val
            : null;
        if (rawAdc !== null && rawAdc >= 0 && rawAdc <= 4095) {
          const adc = Math.round(rawAdc);
          const effectiveThreshold = typeof json.threshold === 'number' ? json.threshold : threshold;
          const isAlarm = typeof json.alarm === 'boolean' ? json.alarm : adc >= effectiveThreshold;
          const board: BoardType | undefined =
            json.board === 'stm32c031c6' || json.board === 'esp32' ? json.board : undefined;

          // Check if adc2 is provided
          let sensors: SensorNode[] | undefined;
          let sensor2: Partial<SensorNode> | undefined;
          if (typeof json.adc2 === 'number') {
            const adc2 = Math.round(json.adc2);
            sensor2 = {
              id: 's2',
              name: 'Sensor 2 (Living Room)',
              location: 'Living Room / Cylinder Storage',
              pin: 35,
              adc: adc2,
              threshold: effectiveThreshold,
              alarm: adc2 >= effectiveThreshold,
              status: adc2 >= effectiveThreshold ? 'critical' : adc2 > effectiveThreshold - 400 ? 'warning' : 'normal',
            };
            sensors = [
              {
                id: 's1',
                name: 'Sensor 1 (Kitchen)',
                location: 'Kitchen / Cooking Area',
                pin: 34,
                adc,
                threshold: effectiveThreshold,
                alarm: isAlarm,
                status: isAlarm ? 'critical' : adc > effectiveThreshold - 400 ? 'warning' : 'normal',
              },
              sensor2 as SensorNode,
            ];
          }

          return {
            adc,
            threshold: effectiveThreshold,
            thresholdLow: json.thresholdLow || Math.max(100, effectiveThreshold - 150),
            alarm: isAlarm,
            ready: json.ready !== false,
            board,
            pinVoltage: json.pinVoltage,
            sensorVoltage: json.sensorVoltage,
            sensors,
            sensor1: sensors ? sensors[0] : undefined,
            sensor2,
            green_led: json.green_led ?? !isAlarm,
            red_led: json.red_led ?? isAlarm,
            buzzer: json.buzzer ?? isAlarm,
          };
        }
      } catch {
        // ignore invalid json
      }
    }

    // Pattern 2: Dual Sensor Text (e.g., "S1: 2815 | S2: 1240" or "Sensor 1: 2815, Sensor 2: 1240")
    const dualMatch = clean.match(/(?:s1|sensor\s*1)[:\s=]+(\d+).*?(?:s2|sensor\s*2)[:\s=]+(\d+)/i);
    if (dualMatch) {
      const adc1 = parseInt(dualMatch[1], 10);
      const adc2 = parseInt(dualMatch[2], 10);
      if (!isNaN(adc1) && !isNaN(adc2)) {
        const isAlarm1 = adc1 >= threshold;
        const isAlarm2 = adc2 >= threshold;
        const isAlarm = isAlarm1 || isAlarm2;
        const pinVoltage1 = Number(((adc1 / 4095) * 3.3).toFixed(2));
        const pinVoltage2 = Number(((adc2 / 4095) * 3.3).toFixed(2));

        const sensor1: SensorNode = {
          id: 's1',
          name: 'Sensor 1 (Kitchen)',
          location: 'Kitchen / Cooking Area',
          pin: 34,
          adc: adc1,
          pinVoltage: pinVoltage1,
          sensorVoltage: Number((pinVoltage1 / 0.625).toFixed(2)),
          threshold,
          alarm: isAlarm1,
          status: isAlarm1 ? 'critical' : adc1 > threshold - 400 ? 'warning' : 'normal',
        };

        const sensor2: SensorNode = {
          id: 's2',
          name: 'Sensor 2 (Living Room)',
          location: 'Living Room / Cylinder Storage',
          pin: 35,
          adc: adc2,
          pinVoltage: pinVoltage2,
          sensorVoltage: Number((pinVoltage2 / 0.625).toFixed(2)),
          threshold,
          alarm: isAlarm2,
          status: isAlarm2 ? 'critical' : adc2 > threshold - 400 ? 'warning' : 'normal',
        };

        return {
          adc: Math.max(adc1, adc2),
          threshold,
          thresholdLow: Math.max(100, threshold - 150),
          alarm: isAlarm,
          ready: true,
          board: 'esp32',
          pinVoltage: pinVoltage1,
          sensorVoltage: sensor1.sensorVoltage,
          sensors: [sensor1, sensor2],
          sensor1,
          sensor2,
          green_led: !isAlarm,
          red_led: isAlarm,
          buzzer: isAlarm,
        };
      }
    }

    // Pattern 3: Universal regex matching ANY single-sensor serial format:
    // "Gas ADC Value: 516 | Pin Volts: 0.41V | Sensor Volts: 0.66V"
    // "Gas ADC: 516 (0.42V) | Flame: Safe | Status: Normal"
    // "Gas Value: 516", "ADC: 516", "MQ-2 ADC: 516", "[READING] val: 516"
    const adcMatch =
      clean.match(/(?:gas\s*(?:adc\s*)?(?:value)?|adc|raw|reading|sensor|val)[:\s=]+(\d+)/i) ||
      clean.match(/(?:gas|adc)[^\d]*(\d{1,4})/i);

    if (adcMatch) {
      const adc = parseInt(adcMatch[1], 10);
      if (!isNaN(adc) && adc >= 0 && adc <= 4095) {
        const pinVMatch =
          clean.match(/pin\s*volts?[:\s]*([\d.]+)v?/i) ||
          clean.match(/\(([\d.]+)v\)/i);
        const sensorVMatch = clean.match(/sensor\s*volts?[:\s]*([\d.]+)v?/i);

        const pinVoltage = pinVMatch
          ? parseFloat(pinVMatch[1])
          : Number(((adc / 4095) * 3.3).toFixed(2));
        const sensorVoltage = sensorVMatch
          ? parseFloat(sensorVMatch[1])
          : Number((pinVoltage / 0.625).toFixed(2));

        const isAlarm =
          clean.includes('WARNING') ||
          clean.includes('ALARM') ||
          clean.includes('HIGH') ||
          adc >= threshold;

        const isWarmup =
          clean.includes('WARM') ||
          clean.includes('Warming') ||
          clean.includes('Initializing');

        return {
          adc,
          threshold,
          thresholdLow: Math.max(100, threshold - 150),
          alarm: isAlarm,
          ready: !isWarmup,
          pinVoltage,
          sensorVoltage,
          green_led: !isAlarm && !isWarmup,
          red_led: isAlarm,
          buzzer: isAlarm,
        };
      }
    }

    // Pattern 4: Simple raw integer on a single line: "516"
    if (/^\d{1,4}$/.test(clean)) {
      const adc = parseInt(clean, 10);
      if (adc >= 0 && adc <= 4095) {
        const isAlarm = adc >= threshold;
        const pinVoltage = Number(((adc / 4095) * 3.3).toFixed(2));
        return {
          adc,
          threshold,
          thresholdLow: Math.max(100, threshold - 150),
          alarm: isAlarm,
          ready: true,
          pinVoltage,
          sensorVoltage: Number((pinVoltage / 0.625).toFixed(2)),
          green_led: !isAlarm,
          red_led: isAlarm,
          buzzer: isAlarm,
        };
      }
    }

    return null;
  }

  public async disconnect(): Promise<void> {
    this.isReading = false;
    try {
      if (this.reader) {
        await this.reader.cancel();
        this.reader.releaseLock();
      }
      if (this.readableClosed) {
        await this.readableClosed.catch(() => {});
      }
      if (this.port) {
        await this.port.close();
      }
    } catch {
      // Ignore cleanup errors
    } finally {
      this.reader = null;
      this.readableClosed = null;
      this.port = null;
    }
  }
}

export const webSerialClient = new WebSerialClient();

import { BoardType, ESPTelemetry } from '../types';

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

    // Pattern 1: JSON Payload: {"adc": 516, ...} or {"val": 516, ...}
    if (clean.startsWith('{') && clean.endsWith('}')) {
      try {
        const json = JSON.parse(clean);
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
          return {
            adc,
            threshold: effectiveThreshold,
            thresholdLow: json.thresholdLow || Math.max(100, effectiveThreshold - 150),
            alarm: isAlarm,
            ready: json.ready !== false,
            board,
            pinVoltage: json.pinVoltage,
            sensorVoltage: json.sensorVoltage,
            green_led: json.green_led ?? !isAlarm,
            red_led: json.red_led ?? isAlarm,
            buzzer: json.buzzer ?? isAlarm,
          };
        }
      } catch {
        // ignore invalid json
      }
    }

    // Pattern 2: Universal regex matching ANY serial format:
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

    // Pattern 3: Simple raw integer on a single line: "516"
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

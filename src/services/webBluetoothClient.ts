import { ESPTelemetry, SensorNode } from '../types';

/**
 * Web Bluetooth BLE Service for AERIS ESP32 Gas Detection System
 * Uses Nordic UART Service (NUS) UUIDs for high-speed wireless telemetry streaming.
 */

export const BLE_NUS_SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const BLE_NUS_TX_CHAR_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // Notify from ESP32
export const BLE_NUS_RX_CHAR_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // Write to ESP32

export class WebBluetoothClient {
  private device: any = null;
  private server: any = null;
  private txChar: any = null;
  private rxChar: any = null;
  private isConnected: boolean = false;
  private lineBuffer: string = '';
  private currentThreshold: number = 1800;
  private onTelemetryCallback: ((telemetry: ESPTelemetry) => void) | null = null;
  private onStatusChangeCallback: ((connected: boolean, deviceName?: string) => void) | null = null;
  private onRawLineCallback: ((line: string) => void) | null = null;

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  public getIsConnected(): boolean {
    return this.isConnected;
  }

  public getDeviceName(): string {
    return this.device?.name || 'ESP32-AERIS-GAS';
  }

  public setThreshold(threshold: number): void {
    this.currentThreshold = threshold;
  }

  public onTelemetry(cb: (t: ESPTelemetry) => void): void {
    this.onTelemetryCallback = cb;
  }

  public onStatusChange(cb: (connected: boolean, name?: string) => void): void {
    this.onStatusChangeCallback = cb;
  }

  public onRawLine(cb: (line: string) => void): void {
    this.onRawLineCallback = cb;
  }

  public async connect(): Promise<boolean> {
    if (!this.isSupported()) {
      throw new Error('Web Bluetooth is not supported in this browser. Please use Chrome or Edge.');
    }

    try {
      // Request Bluetooth device with Nordic UART Service or matching prefix
      const nav = navigator as any;
      const device = await nav.bluetooth.requestDevice({
        filters: [
          { namePrefix: 'AERIS' },
          { namePrefix: 'ESP32' },
          { services: [BLE_NUS_SERVICE_UUID] },
        ],
        optionalServices: [BLE_NUS_SERVICE_UUID],
      });

      if (!device || !device.gatt) {
        throw new Error('Selected Bluetooth device does not support GATT.');
      }

      this.device = device;
      this.device.addEventListener('gattserverdisconnected', this.handleDisconnected.bind(this));

      // Connect to GATT server
      const server = await device.gatt.connect();
      this.server = server;

      // Access Nordic UART Service
      const service = await server.getPrimaryService(BLE_NUS_SERVICE_UUID);

      // Access TX Characteristic for incoming data notifications
      const txChar = await service.getCharacteristic(BLE_NUS_TX_CHAR_UUID);
      this.txChar = txChar;
      await txChar.startNotifications();
      txChar.addEventListener('characteristicvaluechanged', this.handleNotification.bind(this));

      // Access RX Characteristic for sending commands
      try {
        const rxChar = await service.getCharacteristic(BLE_NUS_RX_CHAR_UUID);
        this.rxChar = rxChar;
      } catch {
        // RX optional
      }

      this.isConnected = true;
      if (this.onStatusChangeCallback) {
        this.onStatusChangeCallback(true, device.name || 'ESP32 BLE');
      }

      return true;
    } catch (err: any) {
      this.disconnect();
      throw err;
    }
  }

  public async disconnect(): Promise<void> {
    try {
      if (this.txChar) {
        try {
          await this.txChar.stopNotifications();
        } catch {}
        this.txChar = null;
      }
      if (this.server && this.server.connected) {
        this.server.disconnect();
      }
      this.server = null;
      this.device = null;
      this.rxChar = null;
      this.isConnected = false;
      if (this.onStatusChangeCallback) {
        this.onStatusChangeCallback(false);
      }
    } catch (err) {
      console.warn('Error during BLE disconnect:', err);
    }
  }

  private handleDisconnected(): void {
    this.isConnected = false;
    this.server = null;
    this.txChar = null;
    this.rxChar = null;
    if (this.onStatusChangeCallback) {
      this.onStatusChangeCallback(false);
    }
  }

  private handleNotification(event: any): void {
    const value = event.target.value as DataView;
    if (!value) return;

    const decoder = new TextDecoder('utf-8');
    const chunk = decoder.decode(value);
    this.lineBuffer += chunk;

    const lines = this.lineBuffer.split('\n');
    this.lineBuffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (this.onRawLineCallback) {
        this.onRawLineCallback(line);
      }

      const parsed = this.parseLine(line);
      if (parsed && this.onTelemetryCallback) {
        this.onTelemetryCallback(parsed);
      }
    }
  }

  public async sendCommand(command: string): Promise<void> {
    if (!this.rxChar || !this.isConnected) return;
    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(command + '\n');
      if (this.rxChar.writeValueWithoutResponse) {
        await this.rxChar.writeValueWithoutResponse(data);
      } else {
        await this.rxChar.writeValue(data);
      }
    } catch (err) {
      console.warn('Failed to send BLE command:', err);
    }
  }

  public async testBuzzer(): Promise<void> {
    await this.sendCommand('TEST_BUZZER');
  }

  private parseLine(line: string): ESPTelemetry | null {
    const clean = line.replace(/[\r\n]/g, '').trim();
    const threshold = this.currentThreshold;

    // Pattern 0: Explicit Single-Sensor Telemetry (v4.1+):
    // MQ2_S1,currentAdc,adcMv,volt,alarmState,baseline,deltaSurge,threshold[,fanState,fanMode]
    if (clean.startsWith('MQ2_S1,')) {
      const parts = clean.split(',').map((p) => p.trim());
      if (parts.length >= 4) {
        const raw1 = parseInt(parts[1], 10);
        const adcMv1 = parseInt(parts[2], 10);
        const volt1 = parseFloat(parts[3]);
        if (!isNaN(raw1) && raw1 >= 0 && raw1 <= 4095) {
          const hwAlarm = parts.length >= 5 ? parts[4] === '1' : null;
          const baseHw = parts.length >= 6 ? parseInt(parts[5], 10) : 650;
          const deltaHw = parts.length >= 7 ? parseInt(parts[6], 10) : Math.max(0, raw1 - baseHw);
          const threshHw = parts.length >= 8 ? parseInt(parts[7], 10) : threshold;
          const fanHw = parts.length >= 9 ? parts[8] === '1' : undefined;
          const fanModeHw = parts.length >= 10 ? parseInt(parts[9], 10) : undefined;
          const isAlarm = hwAlarm !== null ? hwAlarm : (raw1 >= threshHw || deltaHw >= 600);

          const sensor1: SensorNode = {
            id: 's1',
            name: 'MQ-2 Gas Sensor',
            location: 'Active Gas Monitoring Zone',
            pin: 34,
            adc: raw1,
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
            adc: raw1,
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
    }

    // Pattern 1: Legacy CSV -> MQ2_DATA,...
    if (clean.startsWith('MQ2_DATA,')) {
      const parts = clean.split(',').map((p) => p.trim());
      const isDualCsv =
        parts.length >= 10 ||
        (parts.length >= 7 && parts[6].includes('.'));
      if (isDualCsv) {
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
          const surge1 = delta1Hw !== undefined ? delta1Hw : Math.max(0, raw1 - (base1Hw ?? 480));
          const surge2 = delta2Hw !== undefined ? delta2Hw : Math.max(0, raw2 - (base2Hw ?? 1060));

          const isAlarm1 = hwAlarm !== null ? (hwAlarm && surge1 >= surge2) : (raw1 >= threshold || surge1 >= 450);
          const isAlarm2 = hwAlarm !== null ? (hwAlarm && surge2 > surge1) : (raw2 >= threshold || surge2 >= 450);
          const isAlarm = hwAlarm !== null ? hwAlarm : (isAlarm1 || isAlarm2);

          const sensor1: SensorNode = {
            id: 's1',
            name: 'Sensor 1 (Kitchen)',
            location: 'Kitchen / Stove Area',
            pin: 34,
            adc: raw1,
            baseline: base1Hw ?? 480,
            deltaAdc: surge1,
            adcVoltage_mV: adcMv1,
            pinVoltage: Number((adcMv1 / 1000).toFixed(2)),
            sensorVoltage: volt1,
            threshold,
            thresholdLow: Math.max(100, threshold - 200),
            alarm: isAlarm1,
            status: isAlarm1 ? 'critical' : surge1 > 200 ? 'warning' : 'normal',
          };

          const sensor2: SensorNode = {
            id: 's2',
            name: 'Sensor 2 (Living Room)',
            location: 'Living Room / Cylinder Storage',
            pin: 35,
            adc: raw2,
            baseline: base2Hw ?? 1060,
            deltaAdc: surge2,
            adcVoltage_mV: adcMv2,
            pinVoltage: Number((adcMv2 / 1000).toFixed(2)),
            sensorVoltage: volt2,
            threshold,
            thresholdLow: Math.max(100, threshold - 200),
            alarm: isAlarm2,
            status: isAlarm2 ? 'critical' : surge2 > 200 ? 'warning' : 'normal',
          };

          return {
            adc: Math.max(raw1, raw2),
            threshold,
            thresholdLow: Math.max(100, threshold - 200),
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
          const hwAlarm = parts.length >= 5 ? parts[4] === '1' : null;
          const baseHw = parts.length >= 6 ? parseInt(parts[5], 10) : 650;
          const deltaHw = parts.length >= 7 ? parseInt(parts[6], 10) : Math.max(0, raw1 - baseHw);
          const threshHw = parts.length >= 8 ? parseInt(parts[7], 10) : threshold;

          const isAlarm = hwAlarm !== null ? hwAlarm : (raw1 >= threshHw || deltaHw >= 600);

          const sensor1: SensorNode = {
            id: 's1',
            name: 'MQ-2 Gas Sensor',
            location: 'Active Gas Monitoring Zone',
            pin: 34,
            adc: raw1,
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
            adc: raw1,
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
    }

    // Pattern 2: JSON Payload
    if (clean.startsWith('{') && clean.endsWith('}')) {
      try {
        const json = JSON.parse(clean);
        if (Array.isArray(json.sensors)) {
          return {
            adc: json.adc ?? 800,
            threshold: json.threshold ?? threshold,
            thresholdLow: json.thresholdLow ?? Math.max(100, threshold - 200),
            alarm: Boolean(json.alarm),
            ready: true,
            board: 'esp32',
            sensors: json.sensors,
            sensor1: json.sensors[0],
            sensor2: json.sensors[1],
            green_led: !json.alarm,
            red_led: Boolean(json.alarm),
            buzzer: Boolean(json.alarm),
          };
        }
      } catch {}
    }

    return null;
  }
}

export const webBluetoothClient = new WebBluetoothClient();

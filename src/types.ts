export type BoardType = 'esp32' | 'stm32c031c6';

export interface BoardProfile {
  id: BoardType;
  name: string;
  shortName: string;
  mcuLabel: string;
  architecture: string;
  hasWifi: boolean;
  hasBluetooth: boolean;
  connectionLabel: string;
  pins: {
    adc: string;
    adcNote: string;
    greenLed: string;
    redLed: string;
    buzzer: string;
    serial: string;
  };
}

/**
 * Individual Sensor Node in Multi-Sensor Setup (e.g., MQ-2 in Kitchen vs Living Room)
 */
export interface SensorNode {
  id: string; // 's1' | 's2'
  name: string; // 'Sensor 1 (Kitchen)'
  location: string; // 'Kitchen Area'
  pin: number; // e.g. 34, 35, 32
  adc: number;
  baseline?: number; // Clean air baseline (tare)
  deltaAdc?: number; // Relative rise above clean air baseline
  adcVoltage_mV?: number;
  pinVoltage?: number;
  sensorVoltage?: number;
  threshold: number;
  thresholdLow?: number;
  alarm: boolean;
  status: 'normal' | 'warning' | 'critical' | 'warming_up';
}

/**
 * Telemetry payload from MCU (ESP32 / STM32) or Cloud Backend
 */
export interface ESPTelemetry {
  adc: number;
  threshold: number;
  alarm: boolean;
  ready: boolean;
  board?: BoardType;
  
  // Analog Voltage & Calibration Signals
  pinVoltage?: number;
  sensorVoltage?: number;
  thresholdLow?: number;
  
  // Multi-Sensor & Multi-Location Extension
  sensors?: SensorNode[];
  activeSensorId?: string; // 'all' | 's1' | 's2'
  sensor1?: Partial<SensorNode>;
  sensor2?: Partial<SensorNode>;

  // Cloud & Extension Fields
  deviceId?: string;
  uptime?: number;
  uptimeMs?: number;
  updatedAt?: string;
  deviceOnline?: boolean;
  green_led?: boolean;
  red_led?: boolean;
  buzzer?: boolean;
  fan?: boolean;
  fanMode?: number; // 0 = AUTO, 1 = MANUAL_ON, 2 = MANUAL_OFF
}

export type ConnectionStatus = 'connected' | 'connecting' | 'offline';

export type ConnectionMode = 'simulation' | 'direct_ap' | 'cloud' | 'usb_serial' | 'bluetooth';

export type SystemAlarmState = 'normal' | 'alarm' | 'warming_up' | 'offline';

export interface InferredHardwareState {
  greenLed: {
    active: boolean;
    isInferred: boolean;
    note: string;
  };
  redLed: {
    active: boolean;
    isInferred: boolean;
    note: string;
  };
  buzzer: {
    active: boolean;
    isInferred: boolean;
    note: string;
  };
  fan?: {
    active: boolean;
    isInferred: boolean;
    note: string;
  };
}

export interface ReadingHistoryPoint {
  id: string;
  timestamp: number;
  timeLabel: string;
  adc: number;
  adc2?: number;
  threshold: number;
}

export interface OllamaLocationAssessment {
  location: string;
  sensorId: string;
  adc: number;
  risk: 'SAFE' | 'ELEVATED' | 'HAZARDOUS' | 'CRITICAL';
  observation: string;
}

export interface OllamaSOPItem {
  id: string;
  task: string;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  detail: string;
  completed?: boolean;
}

export interface OllamaReport {
  id: string;
  timestamp: string;
  model: string;
  trend: 'stable' | 'increasing' | 'decreasing' | 'fluctuating' | 'unknown';
  riskLevel: 'SAFE' | 'ELEVATED' | 'HAZARDOUS' | 'CRITICAL';
  summary: string;
  explanation: string;
  locations: OllamaLocationAssessment[];
  precautions: string[];
  rawResponse: string;
  isMock?: boolean;
  
  // Advanced Gas Intelligence & Physics Engine Extensions
  gasThreatIndex: number; // 0 - 100
  suspectedSource: string; // e.g. "Kitchen / Stove Area"
  sourceConfidence: number; // e.g. 88%
  leakClassification: 'LPG / Propane / Combustible' | 'Smoke / Combustion Particle' | 'Alcohol / Volatile VOC' | 'Clean Air Baseline';
  dispersionVector: string; // e.g. "Actively diffusing from Kitchen towards Living Room (+52 ADC/min)"
  sopChecklist: OllamaSOPItem[];
  customNote?: string;
}

export interface OllamaConfig {
  baseUrl: string; // e.g. 'http://localhost:11434'
  model: string;   // default 'qwen2.5:7b'
  autoAnalyze: boolean;
  intervalSeconds: number; // default 15
}

export interface AlarmEvent {
  id: string;
  type: 'GAS_THRESHOLD_CROSSED' | 'ALARM_CLEARED';
  deviceId: string;
  adc: number;
  threshold: number;
  timestamp: string;
}

export interface DevicePinInfo {
  device: string;
  sensor: string;
  adcPin: string;
  greenLedPin: string;
  redLedPin: string;
  buzzerPin: string;
  ssid: string;
  defaultIp: string;
}

export interface ClientConfig {
  endpoint: string;
  cloudEndpoint: string;
  deviceId: string;
  mode: ConnectionMode;
  pollIntervalMs: number;
  maxHistorySamples: number;
}

import { BoardProfile, BoardType, DevicePinInfo } from './types';

export const DEFAULT_ESP32_CONFIG = {
  endpoint: 'http://192.168.4.1/api',
  pollIntervalMs: 1000,
  maxSamples: 60,
  adcResolution: 4095, // 12-bit ADC (0 - 4095)
  defaultThreshold: 1800,
  defaultThresholdLow: 1500,
  staleTimeoutMs: 3500, // Mark reading as stale if no update for 3.5s
  maxConsecutiveErrors: 3, // Mark offline after 3 consecutive failed fetches
};

export const DEVICE_HARDWARE_INFO: DevicePinInfo = {
  device: 'DOIT ESP32 DevKit V1',
  sensor: 'MQ-2 Semiconductor Gas Sensor (5V VIN)',
  adcPin: 'GPIO 34 (Analog A0 · 12-bit ADC)',
  greenLedPin: 'GPIO 25 (5V Exhaust Fan Relay)',
  redLedPin: 'Board Status LED (Alarm Indicator)',
  buzzerPin: 'GPIO 26 (Active/Passive Buzzer)',
  ssid: 'ESP32-AERIS-GAS',
  defaultIp: '192.168.4.1',
};

export const BOARD_PROFILES: Record<BoardType, BoardProfile> = {
  esp32: {
    id: 'esp32',
    name: 'DOIT ESP32 DevKit V1',
    shortName: 'ESP32',
    mcuLabel: 'ESP32 DevKit V1',
    architecture: 'Xtensa Dual-Core 240MHz',
    hasWifi: true,
    hasBluetooth: true,
    connectionLabel: 'USB Serial / BLE (ESP32-AERIS-GAS)',
    pins: {
      adc: 'GPIO 34',
      adcNote: 'Analog A0 · Fan Relay: GPIO 25',
      greenLed: 'GPIO 25 (Fan)',
      redLed: 'Alarm State',
      buzzer: 'GPIO 26',
      serial: 'CP210x USB (115200)',
    },
  },
  stm32c031c6: {
    id: 'stm32c031c6',
    name: 'STM32C031C6TC',
    shortName: 'STM32C031C6',
    mcuLabel: 'STM32C031C6TC',
    architecture: 'ARM Cortex-M0+ 48MHz',
    hasWifi: false,
    hasBluetooth: false,
    connectionLabel: 'USB-UART / ST-Link VCP (No Wi-Fi / BLE)',
    pins: {
      adc: 'PA0 (ADC_IN0)',
      adcNote: '12k/20k Divider · 3.3V',
      greenLed: 'PA5',
      redLed: 'PA6',
      buzzer: 'PA7',
      serial: 'USART2 PA2/PA3 (115200)',
    },
  },
};

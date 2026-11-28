import { BoardProfile, BoardType, DevicePinInfo } from './types';

export const DEFAULT_ESP32_CONFIG = {
  endpoint: 'http://192.168.4.1/api',
  pollIntervalMs: 1000,
  maxSamples: 60,
  adcResolution: 4095, // 12-bit ADC (0 - 4095)
  defaultThreshold: 3200,
  defaultThresholdLow: 3000,
  staleTimeoutMs: 3500, // Mark reading as stale if no update for 3.5s
  maxConsecutiveErrors: 3, // Mark offline after 3 consecutive failed fetches
};

export const DEVICE_HARDWARE_INFO: DevicePinInfo = {
  device: 'DOIT ESP32 DevKit V1',
  sensor: 'MQ-2 Semiconductor Gas Sensor',
  adcPin: 'GPIO 32 (Analog In) / DO: GPIO 27',
  greenLedPin: 'GPIO 18 (Optional Normal LED)',
  redLedPin: 'GPIO 19 (Optional Alert LED)',
  buzzerPin: 'GPIO 26 (Active Buzzer)',
  ssid: 'ESP32_GAS_ALERT',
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
    connectionLabel: 'Wi-Fi / USB Serial',
    pins: {
      adc: 'GPIO 32',
      adcNote: 'DO: GPIO 27 · 12-bit ADC',
      greenLed: 'GPIO 18',
      redLed: 'GPIO 19',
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

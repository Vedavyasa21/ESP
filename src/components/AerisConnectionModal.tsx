import React, { useState, useEffect } from 'react';
import {
  X,
  Wifi,
  Usb,
  Radio,
  Sparkles,
  Check,
  Copy,
  Cpu,
  AlertTriangle,
  Info,
  Bluetooth,
  Zap,
} from 'lucide-react';
import { BoardType, ConnectionMode, ConnectionStatus, ESPTelemetry } from '../types';
import { BOARD_PROFILES } from '../constants';

interface AerisConnectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: ConnectionMode;
  boardType: BoardType;
  portLabel?: string;
  connectionStatus: ConnectionStatus;
  telemetry: ESPTelemetry;
  cloudEndpoint: string;
  deviceId: string;
  onChangeBoard: (newBoard: BoardType) => void;
  onSelectMode: (newMode: ConnectionMode) => void;
  onConnectUsb: () => void;
  onConnectBluetooth?: () => void;
  onSaveCloudConfig?: (cloudEndpoint: string, deviceId: string) => void;
}

export const AerisConnectionModal: React.FC<AerisConnectionModalProps> = ({
  isOpen,
  onClose,
  mode,
  boardType,
  portLabel,
  connectionStatus,
  telemetry,
  cloudEndpoint,
  deviceId,
  onChangeBoard,
  onSelectMode,
  onConnectUsb,
  onConnectBluetooth,
  onSaveCloudConfig,
}) => {
  const profile = BOARD_PROFILES[boardType];
  const [activeTab, setActiveTab] = useState<'wifi' | 'usb' | 'bluetooth' | 'ap' | 'simulation'>(
    !profile.hasWifi
      ? mode === 'simulation'
        ? 'simulation'
        : 'usb'
      : mode === 'usb_serial'
      ? 'usb'
      : mode === 'bluetooth'
      ? 'bluetooth'
      : mode === 'direct_ap'
      ? 'ap'
      : 'wifi'
  );
  const [stmSnippetKind, setStmSnippetKind] = useState<'stm32duino' | 'hal'>('stm32duino');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedStmCode, setCopiedStmCode] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [editEndpoint, setEditEndpoint] = useState(cloudEndpoint || 'https://gasdetection.vercel.app');
  const [editDeviceId, setEditDeviceId] = useState(deviceId || 'AERIS-01');

  useEffect(() => {
    if (!profile.hasWifi && (activeTab === 'wifi' || activeTab === 'ap')) {
      setActiveTab('usb');
    }
  }, [profile.hasWifi, activeTab]);

  if (!isOpen) return null;

  const isCloudOnline = mode === 'cloud' && Boolean(telemetry.deviceOnline);
  const isUsbOnline = mode === 'usb_serial' && connectionStatus === 'connected';
  const cleanEndpoint = editEndpoint.trim().replace(/\/+$/, '');
  const telemetryUrl = `${cleanEndpoint}/api/telemetry`;

  const arduinoWifiSnippet = `// === AERIS ESP32 GAS MONITOR (USB SERIAL + WI-FI CLOUD) ===
#include <WiFi.h>
#include <WebServer.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

const char* ssid     = "ESP32_HOTSPOT";
const char* password = "password123";
const char* ap_ssid  = "ESP32_GAS_ALERT";
const char* ap_pass  = "12345678";
const char* api_url  = "${telemetryUrl}";

#define GAS_ANALOG        32
#define GAS_DIGITAL       27
#define BUZZER            26
#define BUZZER_ACTIVE_LOW 0
#define USE_DIGITAL_PIN   0

const int THRESHOLD_HIGH = 3200;
const int THRESHOLD_LOW  = 3000;
const unsigned long WARMUP_MS = 5000;

WebServer server(80);
unsigned long startMs = 0;
unsigned long lastSerialMs = 0;
unsigned long lastCloudMs = 0;
int currentVal = 0;
int digitalVal = 1;
bool alarmActive = false;

void setBuzzer(bool on) {
#if BUZZER_ACTIVE_LOW
  digitalWrite(BUZZER, on ? LOW : HIGH);
#else
  digitalWrite(BUZZER, on ? HIGH : LOW);
#endif
}

int readGasAvg() {
  long sum = 0;
  for (int i = 0; i < 16; i++) {
    sum += analogRead(GAS_ANALOG);
    delayMicroseconds(250);
  }
  return (int)(sum / 16);
}

void handleApi() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  String json = "{\\"adc\\":" + String(currentVal) +
                ",\\"threshold\\":" + String(THRESHOLD_HIGH) +
                ",\\"thresholdLow\\":" + String(THRESHOLD_LOW) +
                ",\\"alarm\\":" + String(alarmActive ? "true" : "false") +
                ",\\"ready\\":" + String((millis() - startMs >= WARMUP_MS) ? "true" : "false") + "}";
  server.send(200, "application/json", json);
}

void setup() {
  Serial.begin(115200);
  pinMode(GAS_ANALOG, INPUT);
  pinMode(GAS_DIGITAL, INPUT_PULLUP);
  pinMode(BUZZER, OUTPUT);
  setBuzzer(false);

  analogReadResolution(12);
  analogSetPinAttenuation(GAS_ANALOG, ADC_11db);

  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(ap_ssid, ap_pass);
  WiFi.begin(ssid, password);

  server.on("/api", HTTP_GET, handleApi);
  server.begin();
  startMs = millis();
}

void loop() {
  server.handleClient();
  unsigned long now = millis();
  bool ready = (now - startMs) >= WARMUP_MS;

  currentVal = readGasAvg();
  digitalVal = digitalRead(GAS_DIGITAL);

  bool digitalTrip = (USE_DIGITAL_PIN == 1) && (digitalVal == LOW);
  if (ready) {
    if (!alarmActive && (currentVal >= THRESHOLD_HIGH || digitalTrip)) {
      alarmActive = true;
    } else if (alarmActive && currentVal < THRESHOLD_LOW && !digitalTrip) {
      alarmActive = false;
    }
  }

  setBuzzer(ready && alarmActive);

  if (now - lastSerialMs >= 250) {
    lastSerialMs = now;
    float pinV = (currentVal / 4095.0f) * 3.3f;
    Serial.printf("{\\"board\\":\\"esp32\\",\\"adc\\":%d,\\"digital\\":%d,\\"pinVoltage\\":%.2f,\\"threshold\\":%d,\\"thresholdLow\\":%d,\\"alarm\\":%s,\\"ready\\":%s,\\"buzzer\\":%s}\\n",
                  currentVal, digitalVal, pinV, THRESHOLD_HIGH, THRESHOLD_LOW,
                  alarmActive ? "true" : "false", ready ? "true" : "false", alarmActive ? "true" : "false");
  }

  if (WiFi.status() == WL_CONNECTED && (now - lastCloudMs >= 2000)) {
    lastCloudMs = now;
    WiFiClientSecure client;
    client.setInsecure();
    client.setTimeout(2500);
    HTTPClient http;
    if (http.begin(client, api_url)) {
      http.addHeader("Content-Type", "application/json");
      String json = "{\\"deviceId\\":\\"${editDeviceId}\\",\\"adc\\":" + String(currentVal) +
                    ",\\"threshold\\":" + String(THRESHOLD_HIGH) +
                    ",\\"thresholdLow\\":" + String(THRESHOLD_LOW) +
                    ",\\"alarm\\":" + String(alarmActive ? "true" : "false") +
                    ",\\"ready\\":" + String(ready ? "true" : "false") +
                    ",\\"buzzer\\":" + String(alarmActive ? "true" : "false") + "}";
      http.POST(json);
      http.end();
    }
  }
  delay(20);
}`;

  const stm32ArduinoSnippet = `// === AERIS STM32C031C6TC USB SERIAL FIRMWARE (STM32duino) ===
// Target: STM32C031C6TC / NUCLEO-C031C6 (No Wi-Fi / No BLE)
// Serial: USART2 (PA2 TX / PA3 RX via ST-Link VCP or USB-TTL @ 115200 baud)
#define PIN_MQ2_ADC    PA0
#define PIN_LED_GREEN  PA5
#define PIN_LED_RED    PA6
#define PIN_BUZZER     PA7
const int THRESHOLD_HIGH = 1800;
const int THRESHOLD_LOW  = 1650;

bool alarmActive = false;

void setup() {
  Serial.begin(115200);
  analogReadResolution(12); // STM32C031C6 12-bit ADC (0 - 4095)
  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
}

void loop() {
  long sum = 0;
  for (int i = 0; i < 16; i++) { sum += analogRead(PIN_MQ2_ADC); delay(2); }
  int adc = (int)(sum / 16);

  if (!alarmActive && adc >= THRESHOLD_HIGH) alarmActive = true;
  else if (alarmActive && adc < THRESHOLD_LOW) alarmActive = false;

  digitalWrite(PIN_LED_GREEN, alarmActive ? LOW : HIGH);
  digitalWrite(PIN_LED_RED, alarmActive ? HIGH : LOW);
  digitalWrite(PIN_BUZZER, alarmActive ? HIGH : LOW);

  Serial.print("{\\"board\\":\\"stm32c031c6\\",\\"adc\\":");
  Serial.print(adc);
  Serial.print(",\\"threshold\\":1800,\\"alarm\\":");
  Serial.print(alarmActive ? "true" : "false");
  Serial.println(",\\"ready\\":true}");
  delay(250);
}`;

  const stm32HalSnippet = `/* === AERIS STM32C031C6TC HAL C LOOP (STM32CubeIDE) ===
 * ADC1: PA0 (IN0, 12-bit) | USART2: PA2/PA3 @ 115200 | GPIO: PA5/PA6/PA7
 */
uint32_t sum = 0;
for (int i = 0; i < 16; i++) {
  HAL_ADC_Start(&hadc1);
  if (HAL_ADC_PollForConversion(&hadc1, 10) == HAL_OK) {
    sum += HAL_ADC_GetValue(&hadc1);
  }
}
int adc = (int)(sum / 16);
if (!alarmActive && adc >= 1800) alarmActive = 1;
else if (alarmActive && adc < 1650) alarmActive = 0;

HAL_GPIO_WritePin(GPIOA, GPIO_PIN_5, alarmActive ? GPIO_PIN_RESET : GPIO_PIN_SET);
HAL_GPIO_WritePin(GPIOA, GPIO_PIN_6 | GPIO_PIN_7, alarmActive ? GPIO_PIN_SET : GPIO_PIN_RESET);

char msg[128];
int len = snprintf(msg, sizeof(msg),
  "{\\"board\\":\\"stm32c031c6\\",\\"adc\\":%d,\\"threshold\\":1800,\\"alarm\\":%s,\\"ready\\":true}\\r\\n",
  adc, alarmActive ? "true" : "false");
HAL_UART_Transmit(&huart2, (uint8_t*)msg, len, 100);
HAL_Delay(250);`;

  const handleCopyCode = () => {
    navigator.clipboard.writeText(arduinoWifiSnippet);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  const handleCopyStmCode = () => {
    navigator.clipboard.writeText(stmSnippetKind === 'stm32duino' ? stm32ArduinoSnippet : stm32HalSnippet);
    setCopiedStmCode(true);
    setTimeout(() => setCopiedStmCode(false), 2500);
  };

  const handleCopyUrl = () => {
    navigator.clipboard.writeText(`${editEndpoint.replace(/\/+$/, '')}/api/telemetry`);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  const handleActivateWifiCloud = () => {
    if (!profile.hasWifi) return;
    if (onSaveCloudConfig) {
      onSaveCloudConfig(editEndpoint, editDeviceId);
    }
    onSelectMode('cloud');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/50 backdrop-blur-xs animate-fade-in select-none">
      <div className="bg-[#FAF8F5] rounded-3xl border border-[#E5DFD5] shadow-2xl max-w-2xl w-full overflow-hidden text-[#1A1D20] max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-5 bg-white border-b border-[#ECE6DC] flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-[#EFF5F1] text-[#4E8168] flex items-center justify-center">
              <Cpu className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#1A1D20]">
                {profile.shortName} Hardware Connection Hub
              </h2>
              <p className="text-xs text-[#8A8F95] font-medium">
                {profile.hasWifi
                  ? `Choose how your ${profile.shortName} streams telemetry to this dashboard`
                  : `${profile.name} has no Wi-Fi/Bluetooth — connect via USB Serial (UART / ST-Link VCP)`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-[#8A8F95] hover:text-[#1A1D20] hover:bg-[#F2EDE4] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Target MCU Selector Bar */}
        <div className="px-6 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#6C7177]">
            Target Hardware Board:
          </span>
          <div className="grid grid-cols-2 bg-[#EDE8DF] p-1 rounded-xl gap-1 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => onChangeBoard('esp32')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                boardType === 'esp32'
                  ? 'bg-white text-[#1A1D20] shadow-xs'
                  : 'text-[#6C7177] hover:text-[#1A1D20]'
              }`}
            >
              ESP32 DevKit (Wi-Fi + USB)
            </button>
            <button
              type="button"
              onClick={() => onChangeBoard('stm32c031c6')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                boardType === 'stm32c031c6'
                  ? 'bg-white text-[#1A1D20] shadow-xs'
                  : 'text-[#6C7177] hover:text-[#1A1D20]'
              }`}
            >
              STM32C031C6TC (USB/UART Only)
            </button>
          </div>
        </div>

        {/* Power & Voltage Pin Reference Notice */}
        {profile.id === 'esp32' && (
          <div className="mx-6 mt-3 p-3.5 rounded-2xl bg-[#FFF9EE] border border-[#F2E0BD] text-[#8C6219] flex items-start space-x-2.5">
            <Zap className="w-4 h-4 text-[#C97A3E] shrink-0 mt-0.5" />
            <div className="text-[11px] leading-relaxed">
              <strong>ESP32 Power Pin Guide:</strong> If your board has no pin labeled <code>5V</code>, look for <strong>VIN</strong> (or <strong>V5 / VBUS</strong>) — it supplies 5V directly from the USB port! If powering the MQ-2 from <strong>3V3</strong> (3.3V), clean air baseline sits around <strong>~700-900 ADC</strong>, and the alarm trip point is calibrated to <strong>1800 ADC</strong>.
            </div>
          </div>
        )}

        {/* Tab Navigation */}
        <div className={`grid ${profile.hasBluetooth ? 'grid-cols-5' : 'grid-cols-4'} bg-[#EDE8DF] p-1.5 mx-6 mt-3 rounded-2xl shrink-0 gap-1 text-xs font-bold`}>
          <button
            type="button"
            onClick={() => setActiveTab('usb')}
            className={`py-2 px-2.5 rounded-xl flex items-center justify-center space-x-1 transition-all cursor-pointer ${
              activeTab === 'usb'
                ? 'bg-white text-[#1A1D20] shadow-sm'
                : 'text-[#6C7177] hover:text-[#1A1D20]'
            }`}
          >
            <Usb className="w-3.5 h-3.5 text-[#356396]" />
            <span className="hidden sm:inline">USB Serial</span>
            <span className="sm:hidden">USB</span>
          </button>

          {profile.hasBluetooth && (
            <button
              type="button"
              onClick={() => setActiveTab('bluetooth')}
              className={`py-2 px-2.5 rounded-xl flex items-center justify-center space-x-1 transition-all cursor-pointer ${
                activeTab === 'bluetooth'
                  ? 'bg-white text-[#1A1D20] shadow-sm'
                  : 'text-[#6C7177] hover:text-[#1A1D20]'
              }`}
            >
              <Bluetooth className="w-3.5 h-3.5 text-blue-500" />
              <span className="hidden sm:inline">Bluetooth</span>
              <span className="sm:hidden">BLE</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('wifi')}
            className={`py-2 px-2.5 rounded-xl flex items-center justify-center space-x-1 transition-all cursor-pointer ${
              activeTab === 'wifi'
                ? 'bg-white text-[#1A1D20] shadow-sm'
                : !profile.hasWifi
                ? 'text-[#9A9E9F] opacity-65'
                : 'text-[#6C7177] hover:text-[#1A1D20]'
            }`}
          >
            <Wifi className="w-3.5 h-3.5 text-[#4E8168]" />
            <span className="hidden sm:inline">Wi-Fi Cloud</span>
            <span className="sm:hidden">Wi-Fi</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ap')}
            className={`py-2 px-2.5 rounded-xl flex items-center justify-center space-x-1 transition-all cursor-pointer ${
              activeTab === 'ap'
                ? 'bg-white text-[#1A1D20] shadow-sm'
                : !profile.hasWifi
                ? 'text-[#9A9E9F] opacity-65'
                : 'text-[#6C7177] hover:text-[#1A1D20]'
            }`}
          >
            <Radio className="w-3.5 h-3.5 text-[#C97A3E]" />
            <span className="hidden sm:inline">Local SoftAP</span>
            <span className="sm:hidden">SoftAP</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('simulation')}
            className={`py-2 px-2.5 rounded-xl flex items-center justify-center space-x-1 transition-all cursor-pointer ${
              activeTab === 'simulation'
                ? 'bg-white text-[#1A1D20] shadow-sm'
                : 'text-[#6C7177] hover:text-[#1A1D20]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#8854D0]" />
            <span className="hidden sm:inline">Simulation</span>
            <span className="sm:hidden">Sim</span>
          </button>
        </div>

        {/* Tab Content Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5 text-xs">
          {/* TAB 1: WI-FI CLOUD SYNC */}
          {activeTab === 'wifi' && !profile.hasWifi && (
            <div className="p-5 rounded-2xl bg-[#FFF8EE] border border-[#F0DDC0] text-[#8C5D1F] space-y-3">
              <div className="flex items-center space-x-2 font-extrabold text-sm">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>Wi-Fi & Bluetooth Unavailable on {profile.name}</span>
              </div>
              <p className="leading-relaxed">
                The <strong>STM32C031C6TC</strong> is an ARM Cortex-M0+ microcontroller with <strong>no built-in Wi-Fi or Bluetooth hardware</strong>.
                Use the <strong>USB Serial</strong> tab to stream live 12-bit ADC data over UART / ST-Link VCP at 115200 baud.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('usb')}
                className="px-4 py-2 rounded-xl bg-[#1A1D20] text-white font-bold cursor-pointer hover:bg-black transition-colors"
              >
                Go to USB Serial Setup
              </button>
            </div>
          )}

          {activeTab === 'wifi' && profile.hasWifi && (
            <div className="space-y-4">
              {/* Status Banner */}
              <div
                className={`p-4 rounded-2xl border flex items-center justify-between ${
                  isCloudOnline
                    ? 'bg-[#EFF5F1] border-[#CDE3D5] text-[#2F6146]'
                    : mode === 'cloud'
                    ? 'bg-[#FFF9EE] border-[#F2E0BD] text-[#8C6219]'
                    : 'bg-white border-[#E6E0D4] text-[#4A4F55]'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <span
                    className={`w-3 h-3 rounded-full shrink-0 ${
                      isCloudOnline
                        ? 'bg-[#4E8168] animate-pulse shadow-[0_0_8px_rgba(78,129,104,0.8)]'
                        : mode === 'cloud'
                        ? 'bg-[#E5A038] animate-pulse'
                        : 'bg-gray-400'
                    }`}
                  />
                  <div>
                    <div className="font-extrabold text-xs">
                      {isCloudOnline
                        ? 'ESP32 Wi-Fi is Live & Streaming Telemetry!'
                        : mode === 'cloud'
                        ? 'Listening on Vercel... Waiting for ESP32 ping'
                        : 'Wi-Fi Cloud Sync Ready to Connect'}
                    </div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      {isCloudOnline
                        ? `Live reading: ${telemetry.adc} ADC · Status: ${telemetry.alarm ? '🚨 ALARM' : 'Safe'}`
                        : 'Connect ESP32 to your home/mobile hotspot Wi-Fi to transmit telemetry to Vercel.'}
                    </div>
                  </div>
                </div>

                {mode !== 'cloud' ? (
                  <button
                    onClick={handleActivateWifiCloud}
                    className="px-4 py-2 rounded-xl bg-[#4E8168] hover:bg-[#3E6A54] text-white font-extrabold transition-all cursor-pointer shrink-0 shadow-sm"
                  >
                    Enable Wi-Fi Mode
                  </button>
                ) : (
                  <span className="px-3 py-1 rounded-lg bg-white/70 font-bold text-[10px] uppercase tracking-wider shrink-0 border border-current">
                    Active Mode
                  </span>
                )}
              </div>

              {/* Endpoint Details */}
              <div className="bg-white p-4 rounded-2xl border border-[#E6E0D4] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#1A1D20]">Vercel Cloud Ingestion Endpoint:</span>
                  <button
                    onClick={handleCopyUrl}
                    className="text-[11px] text-[#4E8168] font-bold flex items-center space-x-1 hover:underline cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUrl ? 'Copied!' : 'Copy API URL'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] uppercase font-bold text-[#8A8F95] mb-1">
                      API Base URL
                    </label>
                    <input
                      type="text"
                      value={editEndpoint}
                      onChange={(e) => setEditEndpoint(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#F7F5F0] border border-[#EBE5DB] font-mono text-[11px] text-[#1A1D20] font-bold focus:outline-none focus:border-[#4E8168]"
                      placeholder="https://gasdetection.vercel.app"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-[#8A8F95] mb-1">
                      Device ID
                    </label>
                    <input
                      type="text"
                      value={editDeviceId}
                      onChange={(e) => setEditDeviceId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#F7F5F0] border border-[#EBE5DB] font-mono text-[11px] text-[#1A1D20] font-bold focus:outline-none focus:border-[#4E8168]"
                      placeholder="AERIS-01"
                    />
                  </div>
                </div>

                <div className="text-[11px] text-[#6C7177] leading-relaxed">
                  The ESP32 sends HTTP POST requests to{' '}
                  <code className="bg-[#F2EDE4] px-1.5 py-0.5 rounded text-[#1A1D20] font-mono">
                    {editEndpoint.replace(/\/+$/, '')}/api/telemetry
                  </code>
                  . The Vercel dashboard automatically updates in real-time from anywhere in the world!
                </div>
              </div>

              {/* 3-Step Setup Guide */}
              <div className="bg-white p-5 rounded-2xl border border-[#E6E0D4] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-[#1A1D20] text-xs uppercase tracking-wider">
                    Quick ESP32 Setup (3 Steps)
                  </span>
                  <button
                    onClick={handleCopyCode}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-[#EFF5F1] text-[#4E8168] hover:bg-[#E3EDE6] font-bold transition-colors cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? 'Code Copied!' : 'Copy Arduino Sketch'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl bg-[#F7F5F0] border border-[#EBE5DB]">
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold text-[#8A8F95] uppercase block">
                      1. Mobile Phone Hotspot:
                    </span>
                    <div className="text-[11px] font-mono text-[#1A1D20]">
                      SSID: <strong>ESP32_HOTSPOT</strong><br />
                      Password: <strong>password123</strong> (2.4 GHz)
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold text-[#8A8F95] uppercase block">
                      2. ESP32 Direct Hotspot:
                    </span>
                    <div className="text-[11px] font-mono text-[#1A1D20]">
                      SSID: <strong>ESP32_GAS_ALERT</strong><br />
                      Password: <strong>12345678</strong> (IP: 192.168.4.1)
                    </div>
                  </div>
                </div>

                <ol className="list-decimal list-inside space-y-2 text-[#4A4F55] leading-relaxed pl-1 text-[11.5px]">
                  <li>
                    In <strong>Arduino IDE</strong>, open file{' '}
                    <code className="bg-[#F2EDE4] px-1.5 py-0.5 rounded text-[#1A1D20] font-mono">
                      firmware/aeris_esp32_wifi_val/aeris_esp32_wifi_val.ino
                    </code>{' '}
                    (or click <strong>Copy Arduino Sketch</strong> above).
                  </li>
                  <li>
                    Turn on your phone's personal hotspot with name <strong>ESP32_HOTSPOT</strong> and password <strong>password123</strong> (or use your own router credentials).
                  </li>
                  <li>
                    Click <strong>Upload</strong> in Arduino IDE. The ESP32 will immediately print live gas values (val) to the Serial Monitor and stream them to this website!
                  </li>
                </ol>
              </div>
            </div>
          )}

          {/* TAB: WEB BLUETOOTH (BLE) */}
          {activeTab === 'bluetooth' && (
            <div className="space-y-4">
              <div
                className={`p-4 rounded-2xl border flex items-center justify-between ${
                  mode === 'bluetooth' && connectionStatus === 'connected'
                    ? 'bg-[#EFF5F1] border-[#CDE3D5] text-[#2F6146]'
                    : 'bg-white border-[#E6E0D4] text-[#4A4F55]'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <span
                    className={`w-3 h-3 rounded-full shrink-0 ${
                      mode === 'bluetooth' && connectionStatus === 'connected'
                        ? 'bg-blue-500 animate-pulse shadow-[0_0_8px_rgba(59,130,246,0.8)]'
                        : 'bg-gray-400'
                    }`}
                  />
                  <div>
                    <div className="font-extrabold text-sm text-[#1A1D20]">
                      {mode === 'bluetooth' && connectionStatus === 'connected'
                        ? 'Connected via Web Bluetooth (BLE)'
                        : 'Web Bluetooth Ready (Untethered)'}
                    </div>
                    <div className="text-[11px] text-[#8A8F95]">
                      {mode === 'bluetooth' && connectionStatus === 'connected'
                        ? 'Streaming live MQ-2 gas & exhaust fan telemetry wirelessly'
                        : 'No USB cable or Wi-Fi router required · Connects directly to ESP32'}
                    </div>
                  </div>
                </div>

                {onConnectBluetooth && (
                  <button
                    onClick={() => {
                      onConnectBluetooth();
                      onClose();
                    }}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold transition-all cursor-pointer shadow-sm text-xs flex items-center space-x-1.5"
                  >
                    <Bluetooth className="w-3.5 h-3.5" />
                    <span>Pair Bluetooth</span>
                  </button>
                )}
              </div>

              <div className="bg-white p-5 rounded-2xl border border-[#E6E0D4] space-y-3 leading-relaxed text-[#4A4F55]">
                <h4 className="font-extrabold text-[#1A1D20] text-xs uppercase tracking-wider flex items-center space-x-1.5">
                  <Bluetooth className="w-4 h-4 text-blue-500" />
                  <span>How Web Bluetooth BLE Works:</span>
                </h4>
                <ol className="list-decimal list-inside space-y-1.5 pl-1 text-[11.5px]">
                  <li>The ESP32 firmware advertises the Nordic UART Service (NUS) under the name <strong>ESP32-AERIS-GAS</strong>.</li>
                  <li>Click <strong>Pair Bluetooth</strong> above (or the Bluetooth button in the top bar).</li>
                  <li>In Chrome or Edge's native popup, select <strong>ESP32-AERIS-GAS</strong> and click <strong>Pair</strong>.</li>
                  <li>Telemetry streams wirelessly with low latency directly into your browser!</li>
                </ol>
                <div className="p-3 bg-[#EFF5F1] border border-[#D5E4D9] rounded-xl flex items-start space-x-2 text-[#2D563E]">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="text-[11px]">
                    Requires a Bluetooth 4.0+ BLE adapter and Chrome, Edge, or Opera on Windows, macOS, Android, or Linux.
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: USB SERIAL (COM PORT) */}
          {activeTab === 'usb' && (
            <div className="space-y-4">
              <div
                className={`p-4 rounded-2xl border flex items-center justify-between ${
                  isUsbOnline
                    ? 'bg-[#EFF5F1] border-[#CDE3D5] text-[#2F6146]'
                    : 'bg-white border-[#E6E0D4] text-[#4A4F55]'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <span
                    className={`w-3 h-3 rounded-full shrink-0 ${
                      isUsbOnline
                        ? 'bg-[#4E8168] animate-pulse shadow-[0_0_8px_rgba(78,129,104,0.8)]'
                        : 'bg-gray-400'
                    }`}
                  />
                  <div>
                    <div className="font-extrabold text-xs">
                      {isUsbOnline
                        ? `USB Serial Connected (${portLabel || 'Active'})`
                        : `${profile.shortName} USB Serial Ready`}
                    </div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      {isUsbOnline
                        ? `Live reading: ${telemetry.adc} ADC · Web Serial 115200 Baud`
                        : `Plug in ${profile.shortName} (${profile.pins.serial}) and stream directly without Wi-Fi.`}
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => {
                    onConnectUsb();
                    onClose();
                  }}
                  className={`px-4 py-2 rounded-xl font-extrabold transition-all cursor-pointer shrink-0 shadow-sm ${
                    isUsbOnline
                      ? 'bg-[#2F6146] text-white hover:bg-[#254F38]'
                      : 'bg-[#1A1D20] text-white hover:bg-black'
                  }`}
                >
                  {isUsbOnline ? 'Reconnect USB' : 'Connect via USB'}
                </button>
              </div>

              {boardType === 'stm32c031c6' && (
                <div className="bg-white p-5 rounded-2xl border border-[#E6E0D4] space-y-3 leading-relaxed text-[#4A4F55]">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h4 className="font-extrabold text-[#1A1D20] text-xs uppercase tracking-wider">
                      STM32C031C6TC Wiring & Firmware (No Wi-Fi / BLE)
                    </h4>
                    <div className="flex items-center space-x-1.5">
                      <button
                        type="button"
                        onClick={() => setStmSnippetKind('stm32duino')}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                          stmSnippetKind === 'stm32duino'
                            ? 'bg-[#1A1D20] text-white'
                            : 'bg-[#F2EDE4] text-[#4A4F55]'
                        }`}
                      >
                        Arduino (STM32duino)
                      </button>
                      <button
                        type="button"
                        onClick={() => setStmSnippetKind('hal')}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                          stmSnippetKind === 'hal'
                            ? 'bg-[#1A1D20] text-white'
                            : 'bg-[#F2EDE4] text-[#4A4F55]'
                        }`}
                      >
                        STM32Cube HAL C
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyStmCode}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-[#EFF5F1] text-[#4E8168] hover:bg-[#E3EDE6] font-bold text-[10px] cursor-pointer"
                      >
                        {copiedStmCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedStmCode ? 'Copied!' : 'Copy Code'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-xl bg-[#F7F5F0] border border-[#EBE5DB] text-[11px] font-mono">
                    <div><span className="text-[#8A8F95] block text-[9px]">MQ-2 ADC (12-bit)</span><strong>PA0 (ADC_IN0)</strong></div>
                    <div><span className="text-[#8A8F95] block text-[9px]">Green LED</span><strong>PA5</strong></div>
                    <div><span className="text-[#8A8F95] block text-[9px]">Red LED / Buzzer</span><strong>PA6 / PA7</strong></div>
                    <div><span className="text-[#8A8F95] block text-[9px]">UART @ 115200</span><strong>PA2 TX / PA3 RX</strong></div>
                  </div>

                  <p className="text-[11px]">
                    <strong>STM32C031C6TC Note:</strong> Because STM32C031C6TC has no native USB peripheral, Wi-Fi, or Bluetooth, connect via a <strong>NUCLEO-C031C6 ST-Link Virtual COM Port</strong> or wire a <strong>USB-to-TTL adapter</strong> (CH340/CP2102/FTDI) to <code>PA2 (TX)</code> / <code>PA3 (RX)</code> at <strong>115200 baud</strong>.
                    Ready-to-flash files are in <code>firmware/stm32_c031c6/</code>.
                  </p>
                </div>
              )}

              <div className="bg-white p-5 rounded-2xl border border-[#E6E0D4] space-y-3 leading-relaxed text-[#4A4F55]">
                <h4 className="font-extrabold text-[#1A1D20] text-xs uppercase tracking-wider">
                  How USB Serial Works:
                </h4>
                <p>
                  Web Serial API connects your browser directly to your {profile.shortName}'s serial COM port at <strong>115200 baud</strong>.
                  Accepts JSON (<code>{`{"adc":842,"threshold":1800,"alarm":false}`}</code>), <code>ADC: 842</code>, or plain integers. No internet connection or router required.
                </p>
                <div className="p-3 bg-[#EFF5F1] border border-[#D5E4D9] rounded-xl flex items-start space-x-2 text-[#2D563E]">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="text-[11px]">
                    Supported on Chromium browsers (Google Chrome, Microsoft Edge, Opera, Brave) on macOS/Windows/Linux.
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: LOCAL SOFTAP (192.168.4.1) */}
          {activeTab === 'ap' && !profile.hasWifi && (
            <div className="p-5 rounded-2xl bg-[#FFF8EE] border border-[#F0DDC0] text-[#8C5D1F] space-y-3">
              <div className="flex items-center space-x-2 font-extrabold text-sm">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>Local SoftAP Requires Wi-Fi Hardware</span>
              </div>
              <p className="leading-relaxed">
                <strong>{profile.name}</strong> does not include Wi-Fi or Bluetooth. Please use <strong>USB Serial</strong> to stream sensor telemetry.
              </p>
            </div>
          )}

          {activeTab === 'ap' && profile.hasWifi && (
            <div className="space-y-4">
              <div className="bg-white p-5 rounded-2xl border border-[#E6E0D4] space-y-3 leading-relaxed text-[#4A4F55]">
                <div className="flex items-center space-x-2 text-[#C97A3E]">
                  <Radio className="w-5 h-5" />
                  <h4 className="font-extrabold text-[#1A1D20] text-sm">
                    ESP32 Direct Wi-Fi Hotspot (SoftAP)
                  </h4>
                </div>
                <p>
                  In this mode, the ESP32 broadcasts its own Wi-Fi network named <strong>ESP32_GAS_ALERT</strong> (Password: <strong>12345678</strong>, IP: <code className="bg-[#F2EDE4] px-1 rounded font-mono">192.168.4.1</code>).
                </p>
                <div className="p-3 bg-[#FFF8EE] border border-[#F0DDC0] rounded-xl flex items-start space-x-2 text-[#8C5D1F]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="text-[11px]">
                    <strong>Note for Vercel HTTPS:</strong> Browsers block direct HTTP requests to local IPs like <code>192.168.4.1</code> from secure HTTPS websites. For remote viewing on Vercel, please use <strong>Wi-Fi Cloud mode</strong> or access the ESP32 directly via your phone/laptop browser at{' '}
                    <a
                      href="http://192.168.4.1"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-bold"
                    >
                      http://192.168.4.1
                    </a>.
                  </span>
                </div>

                <div className="pt-2">
                  <button
                    onClick={() => {
                      onSelectMode('direct_ap');
                      onClose();
                    }}
                    className="w-full py-2.5 rounded-xl bg-[#C97A3E] hover:bg-[#B36932] text-white font-extrabold transition-all cursor-pointer shadow-sm"
                  >
                    Switch to Direct AP Mode (192.168.4.1)
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: SIMULATION */}
          {activeTab === 'simulation' && (
            <div className="space-y-4">
              <div className="bg-white p-5 rounded-2xl border border-[#E6E0D4] space-y-3 leading-relaxed text-[#4A4F55]">
                <div className="flex items-center space-x-2 text-[#8854D0]">
                  <Sparkles className="w-5 h-5" />
                  <h4 className="font-extrabold text-[#1A1D20] text-sm">
                    Interactive Demonstration Simulator
                  </h4>
                </div>
                <p>
                  Demonstrate the full AERIS Gas Leakage platform without requiring any physical {profile.shortName} or sensors connected.
                  You can toggle safe values (2815 ADC) or trigger real hazard alarms (3550 ADC) with industrial sound alerts.
                </p>
                <button
                  onClick={() => {
                    onSelectMode('simulation');
                    onClose();
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#8854D0] hover:bg-[#7442B8] text-white font-extrabold transition-all cursor-pointer shadow-sm"
                >
                  Activate Demo Simulator Mode
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-white border-t border-[#ECE6DC] flex items-center justify-between shrink-0">
          <div className="text-[11px] text-[#8A8F95]">
            Board: <strong className="text-[#1A1D20] uppercase font-bold">{profile.shortName}</strong> · Mode:{' '}
            <strong className="text-[#1A1D20] uppercase font-bold">{mode}</strong>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-[#EDE8DF] hover:bg-[#E2DDD3] text-[#1A1D20] font-extrabold transition-colors cursor-pointer text-xs"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

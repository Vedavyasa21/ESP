/*
  =============================================================================
  AERIS · ESP32 GAS LEAKAGE MONITOR (USB SERIAL + WI-FI CLOUD + SOFTAP)
  =============================================================================
  Hardware Pinout:
  - MQ-2 Analog AO  : GPIO 32 (12-bit ADC)
  - MQ-2 Digital DO : GPIO 27 (Optional, disabled by default if pot uncalibrated)
  - Active Buzzer   : GPIO 26 (Set BUZZER_ACTIVE_LOW to 1 if buzzer is LOW-triggered)
  - Optional LEDs   : GPIO 18 (Green Safe), GPIO 19 (Red Alarm)

  Threshold Calibration (Matches ~2815 ADC Clean-Air Baseline):
  - Trip Threshold  : 3200 ADC
  - Clear Hysteresis: 3000 ADC
  =============================================================================
*/

#include <WiFi.h>
#include <WebServer.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

// Wi-Fi Credentials (Non-blocking: USB Serial & Buzzer work even without Wi-Fi)
const char* STA_SSID = "ESP32_HOTSPOT";
const char* STA_PASS = "password123";
const char* AP_SSID  = "ESP32_GAS_ALERT";
const char* AP_PASS  = "12345678";

const char* VERCEL_API_URL = "https://gasdetection.vercel.app/api/telemetry";
const char* DEVICE_ID      = "AERIS-01";

// Hardware Pins
#define GAS_ANALOG        32
#define GAS_DIGITAL       27
#define BUZZER            26
#define LED_GREEN         18
#define LED_RED           19

// Hardware Options
#define BUZZER_ACTIVE_LOW 0  // Change to 1 if buzzer rings when set LOW
#define USE_DIGITAL_PIN   0  // Change to 1 only after tuning MQ-2 blue trimpot

// Thresholds & Timing
const int GAS_THRESHOLD_HIGH = 3200;
const int GAS_THRESHOLD_LOW  = 3000;
const unsigned long WARMUP_MS = 5000;

WebServer server(80);
unsigned long systemStartTime = 0;
unsigned long lastSerialPrint = 0;
unsigned long lastVercelPost  = 0;
unsigned long lastWifiCheck   = 0;

int   currentGasVal   = 0;
int   currentDigVal   = 1;
float currentPinVolts = 0.0f;
bool  isAlarmActive   = false;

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
  bool ready = (millis() - systemStartTime) >= WARMUP_MS;
  String json = "{";
  json += "\"adc\":" + String(currentGasVal) + ",";
  json += "\"val\":" + String(currentGasVal) + ",";
  json += "\"digital\":" + String(currentDigVal) + ",";
  json += "\"pinVoltage\":" + String(currentPinVolts, 2) + ",";
  json += "\"sensorVoltage\":" + String(currentPinVolts / 0.625f, 2) + ",";
  json += "\"threshold\":" + String(GAS_THRESHOLD_HIGH) + ",";
  json += "\"thresholdLow\":" + String(GAS_THRESHOLD_LOW) + ",";
  json += "\"alarm\":" + String(isAlarmActive ? "true" : "false") + ",";
  json += "\"ready\":" + String(ready ? "true" : "false") + ",";
  json += "\"green_led\":" + String((ready && !isAlarmActive) ? "true" : "false") + ",";
  json += "\"red_led\":" + String(isAlarmActive ? "true" : "false") + ",";
  json += "\"buzzer\":" + String(isAlarmActive ? "true" : "false") + ",";
  json += "\"uptimeMs\":" + String(millis() - systemStartTime);
  json += "}";

  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  server.send(200, "application/json", json);
}

void postToVercel(bool ready) {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure();
  client.setTimeout(2500);

  HTTPClient http;
  if (http.begin(client, VERCEL_API_URL)) {
    http.addHeader("Content-Type", "application/json");
    String json = "{";
    json += "\"deviceId\":\"" + String(DEVICE_ID) + "\",";
    json += "\"adc\":" + String(currentGasVal) + ",";
    json += "\"val\":" + String(currentGasVal) + ",";
    json += "\"pinVoltage\":" + String(currentPinVolts, 2) + ",";
    json += "\"threshold\":" + String(GAS_THRESHOLD_HIGH) + ",";
    json += "\"thresholdLow\":" + String(GAS_THRESHOLD_LOW) + ",";
    json += "\"alarm\":" + String(isAlarmActive ? "true" : "false") + ",";
    json += "\"ready\":" + String(ready ? "true" : "false") + ",";
    json += "\"green_led\":" + String((ready && !isAlarmActive) ? "true" : "false") + ",";
    json += "\"red_led\":" + String(isAlarmActive ? "true" : "false") + ",";
    json += "\"buzzer\":" + String(isAlarmActive ? "true" : "false") + ",";
    json += "\"uptimeMs\":" + String(millis() - systemStartTime);
    json += "}";
    http.POST(json);
    http.end();
  }
}

void setup() {
  Serial.begin(115200);

  pinMode(GAS_ANALOG, INPUT);
  pinMode(GAS_DIGITAL, INPUT_PULLUP);
  pinMode(BUZZER, OUTPUT);
  pinMode(LED_GREEN, OUTPUT);
  pinMode(LED_RED, OUTPUT);

  setBuzzer(false);
  digitalWrite(LED_GREEN, LOW);
  digitalWrite(LED_RED, LOW);

  analogReadResolution(12);
  analogSetPinAttenuation(GAS_ANALOG, ADC_11db);

  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(AP_SSID, AP_PASS);
  WiFi.begin(STA_SSID, STA_PASS);

  server.on("/api", HTTP_GET, handleApi);
  server.begin();

  systemStartTime = millis();
}

void loop() {
  server.handleClient();
  unsigned long now = millis();
  bool ready = (now - systemStartTime) >= WARMUP_MS;

  currentGasVal = readGasAvg();
  currentDigVal = digitalRead(GAS_DIGITAL);
  currentPinVolts = (currentGasVal / 4095.0f) * 3.3f;

  bool digitalTrip = (USE_DIGITAL_PIN == 1) && (currentDigVal == LOW);
  if (ready) {
    if (!isAlarmActive && (currentGasVal >= GAS_THRESHOLD_HIGH || digitalTrip)) {
      isAlarmActive = true;
    } else if (isAlarmActive && currentGasVal < GAS_THRESHOLD_LOW && !digitalTrip) {
      isAlarmActive = false;
    }
  }

  if (!ready) {
    setBuzzer(false);
    digitalWrite(LED_GREEN, (now / 400) % 2);
    digitalWrite(LED_RED, LOW);
  } else if (isAlarmActive) {
    setBuzzer(true);
    digitalWrite(LED_GREEN, LOW);
    digitalWrite(LED_RED, HIGH);
  } else {
    setBuzzer(false);
    digitalWrite(LED_GREEN, HIGH);
    digitalWrite(LED_RED, LOW);
  }

  // USB Serial JSON stream @ 115200 baud (compatible with AERIS Web Serial & Serial Monitor)
  if (now - lastSerialPrint >= 250) {
    lastSerialPrint = now;
    Serial.printf("{\"board\":\"esp32\",\"adc\":%d,\"digital\":%d,\"pinVoltage\":%.2f,\"threshold\":%d,\"thresholdLow\":%d,\"alarm\":%s,\"ready\":%s,\"buzzer\":%s}\n",
                  currentGasVal, currentDigVal, currentPinVolts,
                  GAS_THRESHOLD_HIGH, GAS_THRESHOLD_LOW,
                  isAlarmActive ? "true" : "false",
                  ready ? "true" : "false",
                  isAlarmActive ? "true" : "false");
  }

  // Non-blocking Wi-Fi reconnect & cloud push
  if (WiFi.status() != WL_CONNECTED && (now - lastWifiCheck >= 10000)) {
    lastWifiCheck = now;
    WiFi.begin(STA_SSID, STA_PASS);
  }
  if (WiFi.status() == WL_CONNECTED && (now - lastVercelPost >= 2000)) {
    lastVercelPost = now;
    postToVercel(ready);
  }

  delay(20);
}

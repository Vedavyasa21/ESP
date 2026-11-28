/*
  =============================================================================
  AERIS · STM32C031C6TC GAS & SMOKE DETECTION NODE (USB-UART / ST-Link VCP)
  =============================================================================
  Target MCU : STM32C031C6TC (ARM Cortex-M0+, 48 MHz, 32 KB Flash, 12 KB RAM)
  Wireless   : None (STM32C031C6TC has NO Wi-Fi and NO Bluetooth hardware)
  Interface  : Web Serial USB @ 115200 baud via ST-Link VCP or USB-to-TTL (USART2)

  Recommended Pinout (Nucleo-C031C6 / STM32C031C6TC):
  - MQ-2 Analog AO   : PA0 (ADC1_IN0, via 12k/20k 5V->3.3V voltage divider)
  - Safe LED (Green) : PA5 (Onboard LD4 on Nucleo-C031C6, or 220 Ohm to LED)
  - Alert LED (Red)  : PA6 (via 220 Ohm resistor)
  - Active Buzzer    : PA7 (via 2N2222 NPN Transistor & 1k Base Resistor)
  - UART Telemetry   : USART2 PA2 (TX) / PA3 (RX) @ 115200 baud

  Arduino IDE Setup (STM32duino):
  - Board Manager URL: https://github.com/stm32duino/BoardManagerFiles/raw/main/package_stmicroelectronics_index.json
  - Board: STM32 MCU based boards -> Nucleo-64 (NUCLEO-C031C6) or Generic STM32C0xx
  =============================================================================
*/

#include <Arduino.h>

// PIN ASSIGNMENTS (STM32C031C6TC)
#define PIN_MQ2_ADC    PA0
#define PIN_GREEN_LED  PA5
#define PIN_RED_LED    PA6
#define PIN_BUZZER     PA7

// THRESHOLDS WITH HYSTERESIS (12-bit ADC: 0 - 4095)
const int GAS_THRESHOLD_HIGH = 1800; // Trip alarm when ADC >= 1800
const int GAS_THRESHOLD_LOW  = 1650; // Clear alarm when ADC < 1650

// TIMING CONSTANTS (Milliseconds)
const unsigned long WARMUP_TIME_MS     = 15000; // 15-second MQ-2 heater stabilization
const unsigned long SENSOR_INTERVAL_MS = 100;   // Read sensor every 100ms
const unsigned long SERIAL_INTERVAL_MS = 250;   // Stream JSON telemetry every 250ms
const unsigned long ALARM_PULSE_MS     = 200;   // 200ms strobe/siren pulse
const unsigned long WARMUP_BLINK_MS    = 500;   // 500ms blink during warmup

int   rawADC           = 0;
float pinVoltage       = 0.0f;
float sensorVoltage    = 0.0f;
bool  isAlarmActive    = false;
bool  isSystemReady    = false;
bool  alarmPulseState  = false;
bool  warmupBlinkState = false;

unsigned long systemStartTime = 0;
unsigned long lastSensorRead  = 0;
unsigned long lastSerialPrint = 0;
unsigned long lastAlarmPulse  = 0;
unsigned long lastWarmupBlink = 0;

// Oversampled 16-sample ADC average to suppress electrical ripple
int readGasSensor() {
  long sum = 0;
  for (int i = 0; i < 16; i++) {
    sum += analogRead(PIN_MQ2_ADC);
    delayMicroseconds(250);
  }
  return (int)(sum / 16);
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12); // STM32C031C6 hardware 12-bit ADC (0 - 4095)

  pinMode(PIN_MQ2_ADC, INPUT_ANALOG);
  pinMode(PIN_GREEN_LED, OUTPUT);
  pinMode(PIN_RED_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);

  digitalWrite(PIN_GREEN_LED, LOW);
  digitalWrite(PIN_RED_LED, LOW);
  digitalWrite(PIN_BUZZER, LOW);

  systemStartTime = millis();
}

void loop() {
  unsigned long now = millis();

  if (!isSystemReady && (now - systemStartTime >= WARMUP_TIME_MS)) {
    isSystemReady = true;
  }

  // 1. Periodic Sensor Sampling
  if (now - lastSensorRead >= SENSOR_INTERVAL_MS) {
    lastSensorRead = now;
    rawADC = readGasSensor();
    pinVoltage = (rawADC / 4095.0f) * 3.3f;
    sensorVoltage = pinVoltage / 0.625f;

    if (isSystemReady) {
      if (!isAlarmActive && rawADC >= GAS_THRESHOLD_HIGH) {
        isAlarmActive = true;
      } else if (isAlarmActive && rawADC < GAS_THRESHOLD_LOW) {
        isAlarmActive = false;
      }
    }
  }

  // 2. Local Hardware Actuators
  if (!isSystemReady) {
    if (now - lastWarmupBlink >= WARMUP_BLINK_MS) {
      lastWarmupBlink = now;
      warmupBlinkState = !warmupBlinkState;
      digitalWrite(PIN_GREEN_LED, warmupBlinkState ? HIGH : LOW);
    }
    digitalWrite(PIN_RED_LED, LOW);
    digitalWrite(PIN_BUZZER, LOW);
  } else if (isAlarmActive) {
    digitalWrite(PIN_GREEN_LED, LOW);
    if (now - lastAlarmPulse >= ALARM_PULSE_MS) {
      lastAlarmPulse = now;
      alarmPulseState = !alarmPulseState;
      digitalWrite(PIN_RED_LED, alarmPulseState ? HIGH : LOW);
      digitalWrite(PIN_BUZZER, alarmPulseState ? HIGH : LOW);
    }
  } else {
    digitalWrite(PIN_GREEN_LED, HIGH);
    digitalWrite(PIN_RED_LED, LOW);
    digitalWrite(PIN_BUZZER, LOW);
  }

  // 3. Emit JSON Telemetry over UART @ 115200 baud for AERIS Web Serial Dashboard
  if (now - lastSerialPrint >= SERIAL_INTERVAL_MS) {
    lastSerialPrint = now;
    Serial.print("{\"board\":\"stm32c031c6\",\"adc\":");
    Serial.print(rawADC);
    Serial.print(",\"pinVoltage\":");
    Serial.print(pinVoltage, 2);
    Serial.print(",\"sensorVoltage\":");
    Serial.print(sensorVoltage, 2);
    Serial.print(",\"threshold\":");
    Serial.print(GAS_THRESHOLD_HIGH);
    Serial.print(",\"thresholdLow\":");
    Serial.print(GAS_THRESHOLD_LOW);
    Serial.print(",\"alarm\":");
    Serial.print(isAlarmActive ? "true" : "false");
    Serial.print(",\"ready\":");
    Serial.print(isSystemReady ? "true" : "false");
    Serial.print(",\"green_led\":");
    Serial.print((isSystemReady && !isAlarmActive) ? "true" : "false");
    Serial.print(",\"red_led\":");
    Serial.print(isAlarmActive ? "true" : "false");
    Serial.print(",\"buzzer\":");
    Serial.print(isAlarmActive ? "true" : "false");
    Serial.println("}");
  }
}

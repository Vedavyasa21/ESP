/*
 * =============================================================================
 * AERIS · STM32C031C6TC STM32Cube HAL Reference Implementation
 * =============================================================================
 * Target MCU : STM32C031C6Tx (Cortex-M0+, no Wi-Fi / no BLE / no native USB)
 * Peripherals (configure in STM32CubeMX .ioc):
 *   - ADC1   : IN0 (PA0), 12-bit resolution, right-aligned (0 - 4095)
 *   - USART2 : Asynchronous, 115200 baud, 8N1 (PA2 TX, PA3 RX -> ST-Link VCP)
 *   - GPIOA  : PA5 (Green LED Output), PA6 (Red LED Output), PA7 (Buzzer Output)
 *
 * Usage:
 *   Call Aeris_GasMonitor_Run() inside your CubeMX generated main() while(1)
 *   after MX_GPIO_Init(), MX_ADC1_Init(), and MX_USART2_UART_Init().
 * =============================================================================
 */

#include "main.h"
#include <stdio.h>
#include <stdint.h>

extern ADC_HandleTypeDef hadc1;
extern UART_HandleTypeDef huart2;

#define AERIS_THRESHOLD_HIGH  1800
#define AERIS_THRESHOLD_LOW   1650
#define AERIS_WARMUP_MS       15000U

static uint16_t Aeris_ReadMq2Avg(void) {
  uint32_t sum = 0;
  for (uint8_t i = 0; i < 16; i++) {
    HAL_ADC_Start(&hadc1);
    if (HAL_ADC_PollForConversion(&hadc1, 10) == HAL_OK) {
      sum += HAL_ADC_GetValue(&hadc1);
    }
    HAL_ADC_Stop(&hadc1);
  }
  return (uint16_t)(sum / 16U);
}

void Aeris_GasMonitor_Loop(void) {
  const uint32_t start_tick = HAL_GetTick();
  uint32_t last_sample = 0;
  uint32_t last_uart = 0;
  uint32_t last_pulse = 0;
  uint32_t last_blink = 0;

  uint16_t raw_adc = 0;
  uint8_t alarm_active = 0;
  uint8_t pulse_state = 0;
  uint8_t blink_state = 0;
  char tx_buf[192];

  while (1) {
    uint32_t now = HAL_GetTick();
    uint8_t ready = ((now - start_tick) >= AERIS_WARMUP_MS) ? 1 : 0;

    if (now - last_sample >= 100U) {
      last_sample = now;
      raw_adc = Aeris_ReadMq2Avg();

      if (ready) {
        if (!alarm_active && raw_adc >= AERIS_THRESHOLD_HIGH) {
          alarm_active = 1;
        } else if (alarm_active && raw_adc < AERIS_THRESHOLD_LOW) {
          alarm_active = 0;
        }
      }
    }

    if (!ready) {
      if (now - last_blink >= 500U) {
        last_blink = now;
        blink_state = !blink_state;
        HAL_GPIO_WritePin(GPIOA, GPIO_PIN_5, blink_state ? GPIO_PIN_SET : GPIO_PIN_RESET);
      }
      HAL_GPIO_WritePin(GPIOA, GPIO_PIN_6 | GPIO_PIN_7, GPIO_PIN_RESET);
    } else if (alarm_active) {
      HAL_GPIO_WritePin(GPIOA, GPIO_PIN_5, GPIO_PIN_RESET);
      if (now - last_pulse >= 200U) {
        last_pulse = now;
        pulse_state = !pulse_state;
        GPIO_PinState st = pulse_state ? GPIO_PIN_SET : GPIO_PIN_RESET;
        HAL_GPIO_WritePin(GPIOA, GPIO_PIN_6 | GPIO_PIN_7, st);
      }
    } else {
      HAL_GPIO_WritePin(GPIOA, GPIO_PIN_5, GPIO_PIN_SET);
      HAL_GPIO_WritePin(GPIOA, GPIO_PIN_6 | GPIO_PIN_7, GPIO_PIN_RESET);
    }

    if (now - last_uart >= 250U) {
      last_uart = now;
      int len = snprintf(
        tx_buf,
        sizeof(tx_buf),
        "{\"board\":\"stm32c031c6\",\"adc\":%u,\"threshold\":%d,\"alarm\":%s,\"ready\":%s,\"green_led\":%s,\"red_led\":%s,\"buzzer\":%s}\r\n",
        raw_adc,
        AERIS_THRESHOLD_HIGH,
        alarm_active ? "true" : "false",
        ready ? "true" : "false",
        (ready && !alarm_active) ? "true" : "false",
        alarm_active ? "true" : "false",
        alarm_active ? "true" : "false"
      );
      if (len > 0) {
        HAL_UART_Transmit(&huart2, (uint8_t*)tx_buf, (uint16_t)len, 100U);
      }
    }
  }
}

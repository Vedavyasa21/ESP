import { BOARD_PROFILES } from '../constants';
import { BoardType, ESPTelemetry, InferredHardwareState, SensorNode } from '../types';

/**
 * Fetch telemetry from ESP32 /api endpoint.
 * Features:
 * - Cache busting parameter & no-store headers
 * - Timeout handling via AbortController
 * - Error reporting
 */
export async function fetchEspTelemetry(
  endpoint: string,
  timeoutMs: number = 2000
): Promise<ESPTelemetry> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  // Append cache buster
  const separator = endpoint.includes('?') ? '&' : '?';
  const urlWithCacheBuster = `${endpoint}${separator}_cb=${Date.now()}`;

  try {
    const response = await fetch(urlWithCacheBuster, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();

    // Validate expected structure
    if (typeof data.adc !== 'number' || typeof data.threshold !== 'number') {
      throw new Error('Invalid JSON format: missing numerical adc or threshold');
    }

    const adc = Math.round(data.adc);
    const threshold = Math.round(data.threshold);
    const pinVoltage = typeof data.pinVoltage === 'number'
      ? Number(data.pinVoltage.toFixed(2))
      : Number(((adc / 4095.0) * 3.3).toFixed(2));
    const sensorVoltage = typeof data.sensorVoltage === 'number'
      ? Number(data.sensorVoltage.toFixed(2))
      : Number((pinVoltage / 0.625).toFixed(2));

    return {
      adc,
      threshold,
      thresholdLow: typeof data.thresholdLow === 'number' ? Math.round(data.thresholdLow) : Math.max(100, threshold - 200),
      pinVoltage,
      sensorVoltage,
      alarm: Boolean(data.alarm),
      ready: Boolean(data.ready),
      green_led: data.green_led !== undefined ? Boolean(data.green_led) : undefined,
      red_led: data.red_led !== undefined ? Boolean(data.red_led) : undefined,
      buzzer: data.buzzer !== undefined ? Boolean(data.buzzer) : undefined,
      uptime: typeof data.uptime === 'number' ? data.uptime : undefined,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Derives hardware states (Green LED, Red LED, Buzzer).
 * Per the integration requirements:
 * The firmware only returns: adc, threshold, alarm, ready.
 * If direct pins are reported in telemetry (future firmware), we use them.
 * Otherwise, we accurately infer them from documented firmware logic and explicitly
 * flag them as inferred.
 */
export function deriveHardwareStates(
  telemetry: ESPTelemetry | null,
  isOnline: boolean,
  board: BoardType = 'esp32'
): InferredHardwareState {
  const pins = BOARD_PROFILES[board].pins;
  if (!isOnline || !telemetry) {
    return {
      greenLed: {
        active: false,
        isInferred: true,
        note: 'Device offline',
      },
      redLed: {
        active: false,
        isInferred: true,
        note: 'Device offline',
      },
      buzzer: {
        active: false,
        isInferred: true,
        note: 'Device offline',
      },
    };
  }

  // If future firmware reports explicit hardware pins:
  const hasDirectGreen = telemetry.green_led !== undefined;
  const hasDirectRed = telemetry.red_led !== undefined;
  const hasDirectBuzzer = telemetry.buzzer !== undefined;

  const greenActive = hasDirectGreen
    ? Boolean(telemetry.green_led)
    : telemetry.ready && !telemetry.alarm;

  const redActive = hasDirectRed
    ? Boolean(telemetry.red_led)
    : telemetry.alarm;

  const buzzerActive = hasDirectBuzzer
    ? Boolean(telemetry.buzzer)
    : telemetry.alarm;

  return {
    greenLed: {
      active: greenActive,
      isInferred: !hasDirectGreen,
      note: hasDirectGreen ? `Direct ${pins.greenLed} report` : 'Inferred: Active when ready & no alarm',
    },
    redLed: {
      active: redActive,
      isInferred: !hasDirectRed,
      note: hasDirectRed ? `Direct ${pins.redLed} report` : 'Inferred: Active when threshold breached',
    },
    buzzer: {
      active: buzzerActive,
      isInferred: !hasDirectBuzzer,
      note: hasDirectBuzzer ? `Direct ${pins.buzzer} report` : 'Inferred: Active during alarm condition',
    },
  };
}

/**
 * Realistic Simulation Engine for preview and UI validation
 * Allows testing the app safely without an active ESP32 or flammable gas.
 */
class SimulationEngine {
  private baseline = 2815;
  private currentAdc = 2815;
  private baseline2 = 1240;
  private currentAdc2 = 1240;
  private threshold = 3200;
  private isWarmingUp = false;
  private spikeActiveUntil = 0;

  public triggerGasSpike(durationMs: number = 9000): void {
    this.spikeActiveUntil = Date.now() + durationMs;
  }

  public setWarmUp(warming: boolean): void {
    this.isWarmingUp = warming;
  }

  public getTelemetry(): ESPTelemetry {
    const now = Date.now();
    const isSpike = now < this.spikeActiveUntil;

    if (isSpike) {
      // Simulate elevated gas detection (3400 - 3700) on Sensor 1 (Kitchen)
      const target = 3550 + Math.sin(now / 500) * 140;
      this.currentAdc = Math.round(this.currentAdc * 0.7 + target * 0.3);
      // Moderate diffusion to Sensor 2 (Living Room)
      const target2 = 2100 + Math.cos(now / 600) * 90;
      this.currentAdc2 = Math.round(this.currentAdc2 * 0.8 + target2 * 0.2);
    } else {
      // Return to normal baseline with subtle sensor jitter (+- 15)
      const jitter1 = (Math.random() - 0.5) * 28;
      const target1 = this.baseline + jitter1;
      this.currentAdc = Math.round(this.currentAdc * 0.85 + target1 * 0.15);

      const jitter2 = (Math.random() - 0.5) * 20;
      const target2 = this.baseline2 + jitter2;
      this.currentAdc2 = Math.round(this.currentAdc2 * 0.85 + target2 * 0.15);
    }

    const finalAdc1 = Math.max(0, Math.min(4095, this.currentAdc));
    const finalAdc2 = Math.max(0, Math.min(4095, this.currentAdc2));
    const alarm1 = !this.isWarmingUp && finalAdc1 >= this.threshold;
    const alarm2 = !this.isWarmingUp && finalAdc2 >= this.threshold;
    const alarm = alarm1 || alarm2;

    const pinVoltage1 = Number(((finalAdc1 / 4095.0) * 3.3).toFixed(2));
    const sensorVoltage1 = Number((pinVoltage1 / 0.625).toFixed(2));

    const pinVoltage2 = Number(((finalAdc2 / 4095.0) * 3.3).toFixed(2));
    const sensorVoltage2 = Number((pinVoltage2 / 0.625).toFixed(2));

    const sensor1: SensorNode = {
      id: 's1',
      name: 'Sensor 1 (Kitchen)',
      location: 'Kitchen / Stove Area',
      pin: 34,
      adc: finalAdc1,
      adcVoltage_mV: Math.round(pinVoltage1 * 1000),
      pinVoltage: pinVoltage1,
      sensorVoltage: sensorVoltage1,
      threshold: this.threshold,
      thresholdLow: 3000,
      alarm: alarm1,
      status: alarm1 ? 'critical' : finalAdc1 > this.threshold - 400 ? 'warning' : 'normal',
    };

    const sensor2: SensorNode = {
      id: 's2',
      name: 'Sensor 2 (Living Room)',
      location: 'Living Room / Cylinder Storage',
      pin: 35,
      adc: finalAdc2,
      adcVoltage_mV: Math.round(pinVoltage2 * 1000),
      pinVoltage: pinVoltage2,
      sensorVoltage: sensorVoltage2,
      threshold: this.threshold,
      thresholdLow: 3000,
      alarm: alarm2,
      status: alarm2 ? 'critical' : finalAdc2 > this.threshold - 400 ? 'warning' : 'normal',
    };

    return {
      adc: Math.max(finalAdc1, finalAdc2),
      threshold: this.threshold,
      thresholdLow: 3000,
      pinVoltage: pinVoltage1,
      sensorVoltage: sensorVoltage1,
      alarm,
      ready: !this.isWarmingUp,
      sensors: [sensor1, sensor2],
      sensor1,
      sensor2,
    };
  }
}

export const simulator = new SimulationEngine();

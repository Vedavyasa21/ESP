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
      fan: {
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
  const hasDirectFan = telemetry.fan !== undefined;

  const greenActive = hasDirectGreen
    ? Boolean(telemetry.green_led)
    : telemetry.ready && !telemetry.alarm;

  const redActive = hasDirectRed
    ? Boolean(telemetry.red_led)
    : telemetry.alarm;

  const buzzerActive = hasDirectBuzzer
    ? Boolean(telemetry.buzzer)
    : telemetry.alarm;

  const fanActive = hasDirectFan
    ? Boolean(telemetry.fan)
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
    fan: {
      active: fanActive,
      isInferred: !hasDirectFan,
      note: hasDirectFan ? 'Direct GPIO 25 Relay report' : 'Inferred: Auto-ON during alarm',
    },
  };
}

/**
 * Realistic Simulation Engine for preview and UI validation
 * Allows testing the app safely without an active ESP32 or flammable gas.
 */
class SimulationEngine {
  private baseline = 720;
  private currentAdc = 720;
  private threshold = 1800;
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
      const target = 2350 + Math.sin(now / 500) * 140;
      this.currentAdc = Math.round(this.currentAdc * 0.7 + target * 0.3);
    } else {
      const jitter1 = (Math.random() - 0.5) * 24;
      const target1 = this.baseline + jitter1;
      this.currentAdc = Math.round(this.currentAdc * 0.85 + target1 * 0.15);
    }

    const finalAdc1 = Math.max(0, Math.min(4095, this.currentAdc));
    const alarm1 = !this.isWarmingUp && finalAdc1 >= this.threshold;
    const pinVoltage1 = Number(((finalAdc1 / 4095.0) * 3.3).toFixed(2));
    const sensorVoltage1 = Number((pinVoltage1 / 0.625).toFixed(2));

    const sensor1: SensorNode = {
      id: 's1',
      name: 'MQ-2 Gas Sensor',
      location: 'Primary Monitoring Zone (GPIO 34)',
      pin: 34,
      adc: finalAdc1,
      baseline: this.baseline,
      deltaAdc: Math.max(0, finalAdc1 - this.baseline),
      adcVoltage_mV: Math.round(pinVoltage1 * 1000),
      pinVoltage: pinVoltage1,
      sensorVoltage: sensorVoltage1,
      threshold: this.threshold,
      thresholdLow: 1500,
      alarm: alarm1,
      status: alarm1 ? 'critical' : finalAdc1 > this.threshold - 400 ? 'warning' : 'normal',
    };

    return {
      adc: finalAdc1,
      threshold: this.threshold,
      thresholdLow: 1500,
      pinVoltage: pinVoltage1,
      sensorVoltage: sensorVoltage1,
      alarm: alarm1,
      ready: !this.isWarmingUp,
      board: 'esp32',
      sensors: [sensor1],
      sensor1,
      green_led: !alarm1,
      red_led: alarm1,
      buzzer: alarm1,
      fan: alarm1,
      fanMode: 0,
    };
  }
}

export const simulator = new SimulationEngine();

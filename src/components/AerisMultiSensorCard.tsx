import React, { useState } from 'react';
import {
  MapPin,
  Activity,
  Flame,
  ShieldCheck,
  AlertTriangle,
  Layers,
  Sliders,
  Check,
  HelpCircle,
  Volume2,
  Fan,
} from 'lucide-react';
import { SensorNode } from '../types';
import { webSerialClient } from '../services/webSerialClient';
import { webBluetoothClient } from '../services/webBluetoothClient';

interface AerisMultiSensorCardProps {
  sensors: SensorNode[];
  selectedSensorId: string; // 'all' | 's1' | 's2'
  onSelectSensor: (sensorId: string) => void;
  threshold: number;
  fanActive?: boolean;
  fanMode?: number; // 0 = AUTO, 1 = ON, 2 = OFF
  onTriggerSpike?: (sensorId?: string) => void;
}

export const AerisMultiSensorCard: React.FC<AerisMultiSensorCardProps> = ({
  sensors,
  selectedSensorId,
  onSelectSensor,
  threshold,
  fanActive = false,
  fanMode = 0,
}) => {
  // Stored baselines for each sensor (Clean air tare)
  const [baselines, setBaselines] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem('aeris_sensor_baselines');
      if (saved) return JSON.parse(saved);
    } catch {}
    return { s1: 480, s2: 1080 };
  });

  const [calibratedSuccess, setCalibratedSuccess] = useState<boolean>(false);
  const [buzzerTesting, setBuzzerTesting] = useState<boolean>(false);
  const [showExplanation, setShowExplanation] = useState<boolean>(false);
  const [relayActiveLow, setRelayActiveLow] = useState<boolean>(false);

  // Send command over both Serial & BLE
  const sendDualCommand = async (cmd: string) => {
    await webSerialClient.sendCommand(cmd);
    await webBluetoothClient.sendCommand(cmd);
  };

  const handleFanMode = async (mode: 'AUTO' | 'ON' | 'OFF') => {
    await sendDualCommand(`FAN_${mode}`);
  };

  const handleToggleRelayPolarity = async () => {
    const nextLow = !relayActiveLow;
    setRelayActiveLow(nextLow);
    await sendDualCommand(nextLow ? 'FAN_POL:LOW' : 'FAN_POL:HIGH');
  };

  // Test ESP32 hardware buzzer
  const handleTestBuzzer = async () => {
    setBuzzerTesting(true);
    await webSerialClient.testBuzzer();
    await webBluetoothClient.testBuzzer();
    setTimeout(() => setBuzzerTesting(false), 800);
  };

  // Display sensors list
  let displaySensors: SensorNode[] = [...(sensors || [])];
  if (displaySensors.length === 0) {
    displaySensors = [
      {
        id: 's1',
        name: 'MQ-2 Gas Sensor',
        location: 'Primary Monitoring Zone (GPIO 34)',
        pin: 34,
        adc: 680,
        pinVoltage: 0.55,
        sensorVoltage: 0.55,
        threshold,
        alarm: false,
        status: 'normal',
      },
    ];
  }

  // Auto-calibrate clean air baseline
  const handleCalibrateBaselines = () => {
    const newBaselines: Record<string, number> = {};
    for (const sensor of displaySensors) {
      newBaselines[sensor.id] = sensor.adc > 50 ? sensor.adc : (baselines[sensor.id] || 500);
    }
    setBaselines(newBaselines);
    try {
      localStorage.setItem('aeris_sensor_baselines', JSON.stringify(newBaselines));
    } catch {}

    // Send TARE command to ESP32 over Serial and Bluetooth
    webSerialClient.sendCommand('TARE');
    webBluetoothClient.sendCommand('TARE');

    setCalibratedSuccess(true);
    setTimeout(() => setCalibratedSuccess(false), 2500);
  };

  return (
    <div className="bg-white rounded-3xl p-6 border border-[#EAE4D9]/80 shadow-xs transition-all hover:shadow-md space-y-5">
      {/* Header with Title & Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#F2ECE4]">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-2xl bg-[#F6F2EC] flex items-center justify-center text-[#9E4A3B]">
            <Layers className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="font-extrabold text-[#1A1D20] text-base tracking-tight">
                {displaySensors.length > 1 ? 'Multi-Location MQ-2 Sensors' : 'MQ-2 Gas Sensor'}
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider bg-[#EDE7DF] text-[#6B5E51] uppercase">
                {displaySensors.length} {displaySensors.length === 1 ? 'Zone Active' : 'Zones'}
              </span>
            </div>
            <p className="text-xs text-aeris-textMuted mt-0.5">
              {displaySensors.length === 1
                ? 'ESP32 Precision gas detection node on GPIO 34 with acoustic alarm & live telemetry'
                : 'Dual ESP32 gas detection nodes with per-sensor clean-air baseline calibration'}
            </p>
          </div>
        </div>

        {/* Action Controls: Tare Button, Buzzer Test & View Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Test Buzzer Button */}
          <button
            onClick={handleTestBuzzer}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#FAF7F2] text-[#1A1D20] border border-[#EAE4D9] hover:bg-[#F2ECE4] flex items-center space-x-1.5 transition-all cursor-pointer shadow-xs"
            title="Send test signal to ESP32 hardware buzzer"
          >
            <Volume2 className={`w-3.5 h-3.5 text-[#9E4A3B] ${buzzerTesting ? 'animate-bounce' : ''}`} />
            <span>{buzzerTesting ? 'Beeping...' : 'Test Buzzer'}</span>
          </button>

          {/* Why are voltages different info button (only for multi-sensor setups) */}
          {displaySensors.length > 1 && (
            <button
              onClick={() => setShowExplanation(!showExplanation)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#FAF7F2] text-[#6C7177] border border-[#EAE4D9] hover:text-[#1A1D20] flex items-center space-x-1 transition-all cursor-pointer"
              title="Learn why the two sensors have different baseline voltages"
            >
              <HelpCircle className="w-3.5 h-3.5 text-[#9E4A3B]" />
              <span className="hidden md:inline">Why Voltage Differs?</span>
            </button>
          )}

          {/* Clean Air Baseline Tare Button */}
          <button
            onClick={handleCalibrateBaselines}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center space-x-1.5 transition-all cursor-pointer shadow-xs ${
              calibratedSuccess
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-[#9E4A3B] text-white hover:bg-[#853C2E] border-[#9E4A3B]'
            }`}
            title="Set current room air as clean zero baseline"
          >
            {calibratedSuccess ? (
              <>
                <Check className="w-3.5 h-3.5 stroke-[3]" />
                <span>Baseline Calibrated!</span>
              </>
            ) : (
              <>
                <Sliders className="w-3.5 h-3.5" />
                <span>Calibrate Baseline (Tare)</span>
              </>
            )}
          </button>

          {/* Sensor View Switcher (only for multi-sensor setups) */}
          {displaySensors.length > 1 && (
            <div className="flex items-center bg-[#F6F2EC] p-1 rounded-2xl">
              <button
                onClick={() => onSelectSensor('all')}
                className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  selectedSensorId === 'all'
                    ? 'bg-white text-[#1A1D20] shadow-xs'
                    : 'text-aeris-textSecondary hover:text-aeris-textPrimary'
                }`}
              >
                All Zones
              </button>
              {displaySensors.map((sensor) => (
                <button
                  key={sensor.id}
                  onClick={() => onSelectSensor(sensor.id)}
                  className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    selectedSensorId === sensor.id
                      ? 'bg-white text-[#1A1D20] shadow-xs'
                      : 'text-aeris-textSecondary hover:text-aeris-textPrimary'
                  }`}
                >
                  {displaySensors.length === 1 ? 'Main Zone' : sensor.id === 's1' ? 'Kitchen' : 'Living Room'}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Voltage Explanation Callout Box */}
      {showExplanation && (
        <div className="p-4 rounded-2xl bg-[#FFF9EE] border border-[#F2E0BD] text-[#8C6219] text-xs space-y-2 animate-fade-in">
          <div className="flex items-center space-x-2 font-bold text-sm text-[#1A1D20]">
            <HelpCircle className="w-4 h-4 text-[#C97A3E]" />
            <span>Why Sensor 1 reads ~0.40V (480 ADC) and Sensor 2 reads ~0.92V (1060 ADC):</span>
          </div>
          <p className="leading-relaxed">
            In MQ-2 gas sensors, the internal tin dioxide (SnO2) sensing resistance ($R_0$) in clean air varies by <strong>±30% to 50%</strong> straight from the factory. Furthermore, each sensor module's onboard load resistor ($R_L$) and breadboard wire resistance create unique voltage divider offsets.
          </p>
          <p className="leading-relaxed font-semibold">
            ✓ Solution: Click <strong>"Calibrate Baselines (Tare)"</strong> above. The system captures each sensor's unique clean air baseline and measures the gas concentration surge ($\Delta ADC$) above that baseline. Both sensors then trigger with identical sensitivity when gas is introduced!
          </p>
        </div>
      )}

      {/* Sensor Cards Grid */}
      <div className={`grid grid-cols-1 ${displaySensors.length > 1 ? 'md:grid-cols-2' : ''} gap-4`}>
        {displaySensors.map((sensor) => {
          const isSelected = selectedSensorId === 'all' || selectedSensorId === sensor.id;
          const baseline = baselines[sensor.id] || (sensor.id === 's1' ? 480 : 1080);
          
          // Calculate delta above baseline (gas concentration surge)
          const deltaAdc = Math.max(0, sensor.adc - baseline);
          const surgeMargin = 700; // 700 counts above baseline = alarm
          const isAlarm = sensor.alarm || deltaAdc >= surgeMargin || sensor.adc >= threshold;
          const isWarning = !isAlarm && deltaAdc >= surgeMargin - 300;
          
          // Normalized percentage for the visual bar (0% = clean air baseline, 100% = alarm trip)
          const surgePercent = Math.min(100, Math.round((deltaAdc / surgeMargin) * 100));

          return (
            <div
              key={sensor.id}
              onClick={() => onSelectSensor(sensor.id)}
              className={`p-5 rounded-2xl border transition-all cursor-pointer relative overflow-hidden ${
                isSelected ? 'ring-2 ring-[#9E4A3B]/20' : 'opacity-70 hover:opacity-100'
              } ${
                isAlarm
                  ? 'bg-[#FDF2F0] border-[#F0BCB4]'
                  : isWarning
                  ? 'bg-[#FEF9EE] border-[#F7E1AE]'
                  : 'bg-[#FAF7F2] border-[#EAE4D9]'
              }`}
            >
              {/* Top Sensor Info */}
              <div className="flex items-start justify-between mb-3">
                <div className="flex items-center space-x-2.5">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                      isAlarm
                        ? 'bg-[#FBE4E0] text-[#9E4A3B]'
                        : isWarning
                        ? 'bg-[#FDF0D1] text-[#D97706]'
                        : 'bg-[#EAE4D9] text-[#2E5A44]'
                    }`}
                  >
                    {isAlarm ? (
                      <AlertTriangle className="w-4 h-4" />
                    ) : (
                      <MapPin className="w-4 h-4" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center space-x-1.5">
                      <h4 className="text-sm font-bold text-[#1A1D20]">{sensor.name}</h4>
                      <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-black/5 text-[#5A6065]">
                        GPIO {sensor.pin}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#71787E] font-medium">{sensor.location}</p>
                  </div>
                </div>

                {/* Status Pill */}
                <div
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase flex items-center space-x-1 ${
                    isAlarm
                      ? 'bg-[#9E4A3B] text-white shadow-xs'
                      : isWarning
                      ? 'bg-[#D97706] text-white'
                      : 'bg-[#2E5A44]/10 text-[#2E5A44]'
                  }`}
                >
                  {isAlarm ? (
                    <>
                      <Flame className="w-3 h-3 inline animate-pulse" />
                      <span>GAS LEAK</span>
                    </>
                  ) : isWarning ? (
                    <>
                      <Activity className="w-3 h-3 inline" />
                      <span>ELEVATED</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3 h-3 inline" />
                      <span>SAFE</span>
                    </>
                  )}
                </div>
              </div>

              {/* Sensor Metrics: ADC & Voltage */}
              <div className="my-4 flex items-baseline justify-between">
                <div>
                  <div className="text-3xl font-black text-[#1A1D20] tracking-tight leading-none">
                    {sensor.adc.toLocaleString()}{' '}
                    <span className="text-xs font-normal text-aeris-textMuted">ADC</span>
                  </div>
                  <div className="text-[10px] font-bold text-[#6C7177] mt-1 flex items-center space-x-1.5">
                    <span>Baseline: {baseline} ADC</span>
                    <span>•</span>
                    <span className={deltaAdc > 150 ? 'text-[#9E4A3B] font-black' : 'text-[#2E5A44]'}>
                      Surge: +{deltaAdc} ADC
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-base font-black text-[#1A1D20]">
                    {sensor.sensorVoltage ? `${sensor.sensorVoltage.toFixed(2)} V` : `${((sensor.adc / 4095) * 3.3).toFixed(2)} V`}
                  </div>
                  <div className="text-[10px] font-medium text-aeris-textMuted">
                    Sensor Output
                  </div>
                </div>
              </div>

              {/* Relative Gas Presence Progress Gauge Bar */}
              <div className="space-y-1.5">
                <div className="w-full bg-[#EAE4D9]/80 h-2.5 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 rounded-full ${
                      isAlarm ? 'bg-[#9E4A3B]' : isWarning ? 'bg-[#D97706]' : 'bg-[#2E5A44]'
                    }`}
                    style={{ width: `${Math.max(4, surgePercent)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[10px] text-aeris-textMuted font-medium">
                  <span>Baseline: Clean Room Air (0%)</span>
                  <span>Trip Point: +{surgeMargin} ADC</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Exhaust Fan Safety Interlock Bar (GPIO 25 Relay) */}
      <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#EAE4D9] flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-center space-x-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center ${
              fanActive ? 'bg-[#2E5A44] text-white' : 'bg-[#EAE4D9] text-[#5A6065]'
            }`}
          >
            <Fan className={`w-4 h-4 ${fanActive ? 'animate-spin' : ''}`} />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-extrabold text-[#1A1D20]">
                5V Exhaust Fan Relay (GPIO 25)
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  fanActive
                    ? 'bg-[#2E5A44]/15 text-[#2E5A44]'
                    : 'bg-black/5 text-[#6C7177]'
                }`}
              >
                {fanActive ? 'RUNNING' : 'STANDBY'}
              </span>
            </div>
            <p className="text-[10px] text-[#71787E]">
              Auto-activates external battery fan when gas exceeds alarm threshold
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => handleFanMode('AUTO')}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
              fanMode === 0
                ? 'bg-[#1A1D20] text-white border-[#1A1D20]'
                : 'bg-white text-[#6C7177] border-[#EAE4D9] hover:text-[#1A1D20]'
            }`}
          >
            Auto (On Gas)
          </button>
          <button
            onClick={() => handleFanMode('ON')}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
              fanMode === 1
                ? 'bg-[#2E5A44] text-white border-[#2E5A44]'
                : 'bg-white text-[#6C7177] border-[#EAE4D9] hover:text-[#1A1D20]'
            }`}
          >
            Force ON
          </button>
          <button
            onClick={() => handleFanMode('OFF')}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
              fanMode === 2
                ? 'bg-[#9E4A3B] text-white border-[#9E4A3B]'
                : 'bg-white text-[#6C7177] border-[#EAE4D9] hover:text-[#1A1D20]'
            }`}
          >
            Force OFF
          </button>
          <button
            onClick={handleToggleRelayPolarity}
            title="Switch between Active-HIGH and Active-LOW relay boards"
            className="px-2.5 py-1 rounded-xl text-[11px] font-bold bg-white text-[#6C7177] border border-[#EAE4D9] hover:text-[#1A1D20] transition-all cursor-pointer"
          >
            Relay: {relayActiveLow ? 'Active-LOW' : 'Active-HIGH'}
          </button>
        </div>
      </div>
    </div>
  );
};

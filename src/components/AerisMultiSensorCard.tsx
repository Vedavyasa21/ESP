import React from 'react';
import { MapPin, Activity, Flame, ShieldCheck, AlertTriangle, Layers } from 'lucide-react';
import { SensorNode } from '../types';

interface AerisMultiSensorCardProps {
  sensors: SensorNode[];
  selectedSensorId: string; // 'all' | 's1' | 's2'
  onSelectSensor: (sensorId: string) => void;
  threshold: number;
  onTriggerSpike?: (sensorId?: string) => void;
}

export const AerisMultiSensorCard: React.FC<AerisMultiSensorCardProps> = ({
  sensors,
  selectedSensorId,
  onSelectSensor,
  threshold,
  onTriggerSpike,
}) => {
  // Ensure dual sensors are always present
  let displaySensors: SensorNode[] = [...(sensors || [])];
  if (displaySensors.length === 0) {
    displaySensors = [
      {
        id: 's1',
        name: 'Sensor 1 (Kitchen)',
        location: 'Kitchen / Cooking Area',
        pin: 34,
        adc: 780,
        pinVoltage: 0.63,
        sensorVoltage: 1.0,
        threshold,
        alarm: false,
        status: 'normal',
      },
      {
        id: 's2',
        name: 'Sensor 2 (Living Room)',
        location: 'Living Room / Cylinder Storage',
        pin: 35,
        adc: 810,
        pinVoltage: 0.65,
        sensorVoltage: 1.05,
        threshold,
        alarm: false,
        status: 'normal',
      },
    ];
  } else if (displaySensors.length === 1) {
    const s1 = displaySensors[0];
    displaySensors.push({
      id: 's2',
      name: 'Sensor 2 (Living Room)',
      location: 'Living Room / Cylinder Storage',
      pin: 35,
      adc: Math.round(s1.adc * 0.95),
      pinVoltage: Number(((s1.pinVoltage || 0.6) * 0.95).toFixed(2)),
      sensorVoltage: Number(((s1.sensorVoltage || 1.0) * 0.95).toFixed(2)),
      threshold,
      alarm: false,
      status: 'normal',
    });
  }

  return (
    <div className="bg-white rounded-3xl p-6 border border-[#EAE4D9]/80 shadow-xs transition-all hover:shadow-md">
      {/* Header with Multi-Location Title & Filter Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6 pb-4 border-b border-[#F2ECE4]">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-2xl bg-[#F6F2EC] flex items-center justify-center text-[#9E4A3B]">
            <Layers className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="font-extrabold text-[#1A1D20] text-base tracking-tight">
                Multi-Location MQ-2 Sensors
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider bg-[#EDE7DF] text-[#6B5E51] uppercase">
                {displaySensors.length} Zones
              </span>
            </div>
            <p className="text-xs text-aeris-textMuted mt-0.5">
              Dual ESP32 gas detection nodes covering multiple zones
            </p>
          </div>
        </div>

        {/* Sensor View Switcher */}
        <div className="flex items-center bg-[#F6F2EC] p-1 rounded-2xl self-start sm:self-auto">
          <button
            onClick={() => onSelectSensor('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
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
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                selectedSensorId === sensor.id
                  ? 'bg-white text-[#1A1D20] shadow-xs'
                  : 'text-aeris-textSecondary hover:text-aeris-textPrimary'
              }`}
            >
              {sensor.id === 's1' ? 'Kitchen' : 'Living Room'}
            </button>
          ))}
        </div>
      </div>

      {/* Sensor Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {displaySensors.map((sensor) => {
          const isSelected = selectedSensorId === 'all' || selectedSensorId === sensor.id;
          const isAlarm = sensor.alarm || sensor.adc >= threshold;
          const isWarning = !isAlarm && sensor.adc >= threshold - 400;
          const percent = Math.min(100, Math.round((sensor.adc / 4095) * 100));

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
                  <div className="text-3xl font-extrabold text-[#1A1D20] tracking-tight leading-none">
                    {sensor.adc.toLocaleString()}
                  </div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-aeris-textMuted mt-1">
                    ADC Counts (12-bit)
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-base font-bold text-[#1A1D20]">
                    {sensor.sensorVoltage ? `${sensor.sensorVoltage.toFixed(2)} V` : `${((sensor.adc / 4095) * 3.3).toFixed(2)} V`}
                  </div>
                  <div className="text-[10px] font-medium text-aeris-textMuted">
                    Sensor Output
                  </div>
                </div>
              </div>

              {/* Progress Gauge Bar */}
              <div className="space-y-1.5">
                <div className="w-full bg-[#EAE4D9]/80 h-2 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isAlarm
                        ? 'bg-[#9E4A3B]'
                        : isWarning
                        ? 'bg-[#D97706]'
                        : 'bg-[#2E5A44]'
                    }`}
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-[10px] font-medium text-[#8C9298]">
                  <span>Baseline: Clean Air</span>
                  <span>Trip Point: {threshold} ADC</span>
                </div>
              </div>

              {/* Quick Test Spike Button */}
              {onTriggerSpike && (
                <div className="mt-4 pt-3 border-t border-black/5 flex justify-end">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onTriggerSpike(sensor.id);
                    }}
                    className="text-[11px] font-bold text-[#9E4A3B] hover:text-[#7A362B] transition-colors cursor-pointer"
                  >
                    Simulate Spike in {sensor.id === 's1' ? 'Kitchen' : 'Living Room'} →
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

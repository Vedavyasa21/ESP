import React, { useMemo, useState } from 'react';
import { Beaker, AlertTriangle, ShieldCheck, Flame, Info } from 'lucide-react';

interface AerisPPMEstimationCardProps {
  adc: number;
  baseline: number;
  threshold: number;
  isAlarm: boolean;
}

type GasCurveId = 'lpg' | 'methane' | 'hydrogen' | 'smoke';

interface GasCurveProfile {
  id: GasCurveId;
  label: string;
  formula: string;
  // Log-log MQ-2 datasheet curve: log10(ppm) = (log10(Rs/R0) - b) / m
  m: number;
  b: number;
  lelPpm: number;
  oshaLimitPpm: number;
}

const GAS_CURVES: Record<GasCurveId, GasCurveProfile> = {
  lpg: {
    id: 'lpg',
    label: 'LPG / Propane',
    formula: 'C₃H₈ / C₄H₁₀',
    m: -0.47,
    b: 1.3,
    lelPpm: 21000,
    oshaLimitPpm: 1000,
  },
  methane: {
    id: 'methane',
    label: 'Methane / CNG',
    formula: 'CH₄',
    m: -0.38,
    b: 1.38,
    lelPpm: 50000,
    oshaLimitPpm: 1000,
  },
  hydrogen: {
    id: 'hydrogen',
    label: 'Hydrogen',
    formula: 'H₂',
    m: -0.44,
    b: 1.25,
    lelPpm: 40000,
    oshaLimitPpm: 1000,
  },
  smoke: {
    id: 'smoke',
    label: 'Smoke / VOC',
    formula: 'CO / Particulates',
    m: -0.41,
    b: 1.52,
    lelPpm: 15000,
    oshaLimitPpm: 300,
  },
};

function computePpmForCurve(ratio: number, curve: GasCurveProfile): number {
  const logRatio = Math.log10(Math.max(0.01, ratio));
  const logPPM = (logRatio - curve.b) / curve.m;
  const ppmRaw = Math.pow(10, logPPM);
  return Math.max(0, Math.min(50000, Math.round(ppmRaw)));
}

/**
 * Multi-Gas PPM Estimation & LEL Safety Analyzer Card
 * Uses MQ-2 datasheet Rs/R0 log-log sensitivity curves across 4 combustible/toxic gas profiles.
 */
export const AerisPPMEstimationCard: React.FC<AerisPPMEstimationCardProps> = ({
  adc,
  baseline,
  threshold,
  isAlarm,
}) => {
  const [selectedGas, setSelectedGas] = useState<GasCurveId>('lpg');

  const ppmData = useMemo(() => {
    const RL = 10.0; // 10kΩ onboard MQ-2 load resistor
    const VCC = 5.0; // 5V heater/divider supply via ESP32 VIN
    const vOut = (adc / 4095.0) * 3.3;
    const Rs = vOut > 0.01 ? (RL * (VCC - vOut)) / vOut : 999;

    const vOutClean = (Math.max(100, baseline) / 4095.0) * 3.3;
    const RsClean = vOutClean > 0.01 ? (RL * (VCC - vOutClean)) / vOutClean : 50;
    const R0 = RsClean / 9.8; // MQ-2 clean-air Rs/R0 ≈ 9.8

    const ratio = R0 > 0 ? Rs / R0 : 9.8;
    const activeCurve = GAS_CURVES[selectedGas];
    const ppm = computePpmForCurve(ratio, activeCurve);

    const vOutThresh = (threshold / 4095.0) * 3.3;
    const RsThresh = vOutThresh > 0.01 ? (RL * (VCC - vOutThresh)) / vOutThresh : 10;
    const threshPpm = computePpmForCurve(R0 > 0 ? RsThresh / R0 : 1.0, activeCurve);

    const allCurves = (Object.keys(GAS_CURVES) as GasCurveId[]).map((id) => ({
      ...GAS_CURVES[id],
      ppm: computePpmForCurve(ratio, GAS_CURVES[id]),
    }));

    let safety: 'clean' | 'trace' | 'moderate' | 'high' | 'dangerous';
    let safetyLabel: string;
    let safetyColor: string;
    let safetyBg: string;

    if (isAlarm || ppm >= 10000) {
      safety = 'dangerous';
      safetyLabel = isAlarm ? 'ALARM TRIPPED' : 'DANGEROUS';
      safetyColor = 'text-[#9E4A3B]';
      safetyBg = 'bg-[#9E4A3B]/10';
    } else if (ppm >= 5000) {
      safety = 'high';
      safetyLabel = 'HIGH';
      safetyColor = 'text-[#DC2626]';
      safetyBg = 'bg-[#DC2626]/10';
    } else if (ppm >= activeCurve.oshaLimitPpm) {
      safety = 'moderate';
      safetyLabel = 'EXCEEDS TLV';
      safetyColor = 'text-[#D97706]';
      safetyBg = 'bg-[#D97706]/10';
    } else if (ppm >= 200) {
      safety = 'trace';
      safetyLabel = 'Trace Gas';
      safetyColor = 'text-[#4E8168]';
      safetyBg = 'bg-[#4E8168]/10';
    } else {
      safety = 'clean';
      safetyLabel = 'Clean Air';
      safetyColor = 'text-[#2E5A44]';
      safetyBg = 'bg-[#2E5A44]/10';
    }

    const lelPercent = Math.min(100, (ppm / activeCurve.lelPpm) * 100);

    return {
      ppm,
      threshPpm,
      activeCurve,
      allCurves,
      ratio: ratio.toFixed(2),
      Rs: Rs.toFixed(1),
      R0: R0.toFixed(1),
      safety,
      safetyLabel,
      safetyColor,
      safetyBg,
      lelPercent,
      vOut: vOut.toFixed(3),
    };
  }, [adc, baseline, threshold, isAlarm, selectedGas]);

  return (
    <div className="bg-white rounded-3xl p-6 border border-[#EAE4D9]/80 shadow-xs transition-all hover:shadow-md space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-[#F2ECE4]">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-2xl bg-[#F6F2EC] flex items-center justify-center text-[#9E4A3B]">
            <Beaker className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <h3 className="font-extrabold text-[#1A1D20] text-base tracking-tight">
              Multi-Gas PPM &amp; LEL Analyzer
            </h3>
            <p className="text-xs text-aeris-textMuted mt-0.5">
              MQ-2 Rs/R₀ spectroscopy • Trip ≈ {ppmData.threshPpm.toLocaleString()} ppm ({ppmData.activeCurve.label})
            </p>
          </div>
        </div>
        <div className={`px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase flex items-center space-x-1 ${ppmData.safetyBg} ${ppmData.safetyColor}`}>
          {ppmData.safety === 'clean' ? (
            <ShieldCheck className="w-3 h-3" />
          ) : ppmData.safety === 'dangerous' || ppmData.safety === 'high' ? (
            <Flame className="w-3 h-3 animate-pulse" />
          ) : (
            <AlertTriangle className="w-3 h-3" />
          )}
          <span>{ppmData.safetyLabel}</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {ppmData.allCurves.map((c) => {
          const active = c.id === selectedGas;
          return (
            <button
              key={c.id}
              onClick={() => setSelectedGas(c.id)}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                active
                  ? 'bg-[#1A1D20] text-white border-[#1A1D20]'
                  : 'bg-[#FAF7F2] text-[#6C7177] border-[#EAE4D9] hover:text-[#1A1D20]'
              }`}
            >
              {c.label}: {c.ppm.toLocaleString()} ppm
            </button>
          );
        })}
      </div>

      <div className="flex items-end justify-between">
        <div>
          <div
            className={`text-5xl font-black tracking-tight leading-none ${
              ppmData.ppm >= 5000 || isAlarm
                ? 'text-[#9E4A3B]'
                : ppmData.ppm >= ppmData.activeCurve.oshaLimitPpm
                ? 'text-[#D97706]'
                : 'text-[#1A1D20]'
            }`}
          >
            {ppmData.ppm.toLocaleString()}
          </div>
          <div className="text-xs font-bold text-[#6C7177] mt-1">
            PPM ({ppmData.activeCurve.label} · {ppmData.activeCurve.formula})
          </div>
        </div>
        <div className="text-right space-y-1">
          <div className="text-sm font-bold text-[#1A1D20]">Rs/R₀: {ppmData.ratio}</div>
          <div className="text-[10px] text-aeris-textMuted">
            Rs: {ppmData.Rs}kΩ • R₀: {ppmData.R0}kΩ
          </div>
          <div className="text-[10px] text-aeris-textMuted">Vout: {ppmData.vOut}V</div>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between text-[10px] font-bold text-[#6C7177]">
          <span>% of Lower Explosive Limit (LEL = {ppmData.activeCurve.lelPpm.toLocaleString()} ppm)</span>
          <span className={ppmData.lelPercent > 25 ? 'text-[#9E4A3B] font-black' : ''}>
            {ppmData.lelPercent.toFixed(1)}% LEL
          </span>
        </div>
        <div className="w-full bg-[#EAE4D9]/80 h-3 rounded-full overflow-hidden relative">
          <div
            className={`h-full transition-all duration-700 rounded-full ${
              ppmData.lelPercent > 50 ? 'bg-[#9E4A3B]' : ppmData.lelPercent > 25 ? 'bg-[#D97706]' : 'bg-[#2E5A44]'
            }`}
            style={{ width: `${Math.max(2, ppmData.lelPercent)}%` }}
          />
          <div className="absolute top-0 bottom-0 left-[25%] w-[1px] bg-[#D97706]/50" />
          <div className="absolute top-0 bottom-0 left-[50%] w-[1px] bg-[#9E4A3B]/50" />
        </div>
        <div className="flex justify-between text-[9px] text-aeris-textMuted">
          <span>0% (Clean)</span>
          <span className="text-[#D97706]">25% (Action Level)</span>
          <span className="text-[#9E4A3B]">50% (Evacuate)</span>
          <span>100% LEL</span>
        </div>
      </div>

      <div className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#EAE4D9]/50 text-[10px] text-[#6C7177] flex items-start space-x-2">
        <Info className="w-3.5 h-3.5 text-[#9E4A3B] mt-0.5 shrink-0" />
        <div>
          <strong className="text-[#1A1D20]">OSHA / Industrial Standard:</strong> Recommended TLV limit for{' '}
          {ppmData.activeCurve.label} is <strong>{ppmData.activeCurve.oshaLimitPpm.toLocaleString()} ppm</strong>.{' '}
          <strong className="text-[#D97706]">≥25% LEL requires ventilation</strong>,{' '}
          <strong className="text-[#9E4A3B]">≥50% LEL requires immediate evacuation</strong>.
        </div>
      </div>
    </div>
  );
};

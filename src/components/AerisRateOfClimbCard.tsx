import React, { useMemo } from 'react';
import { TrendingUp, TrendingDown, Clock, AlertTriangle, ShieldCheck, Zap, ArrowUp, Activity } from 'lucide-react';
import { ReadingHistoryPoint } from '../types';

interface AerisRateOfClimbCardProps {
  history: ReadingHistoryPoint[];
  threshold: number;
  currentAdc: number;
  baseline: number;
}

/**
 * Predictive Early Warning & Statistical Z-Score Anomaly Detector
 * Combines weighted ΔAdc/Δt trajectory prediction with Z-score micro-leak detection.
 */
export const AerisRateOfClimbCard: React.FC<AerisRateOfClimbCardProps> = ({
  history,
  threshold,
  currentAdc,
  baseline,
}) => {
  const analysis = useMemo(() => {
    const recentPoints = history.slice(-15);
    if (recentPoints.length < 3) {
      return {
        ratePerMinute: 0,
        trend: 'stable' as const,
        secondsToThreshold: Infinity,
        warningLevel: 'none' as const,
        zScore: 0,
        leakSignature: 'Collecting Baseline Window...',
        recentMax: currentAdc,
        recentMin: currentAdc,
        volatility: 0,
      };
    }

    // Weighted ΔAdc/Δt rate calculation
    const rates: number[] = [];
    for (let i = 1; i < recentPoints.length; i++) {
      const dt = (recentPoints[i].timestamp - recentPoints[i - 1].timestamp) / 1000;
      if (dt > 0 && dt < 60) {
        rates.push((recentPoints[i].adc - recentPoints[i - 1].adc) / dt);
      }
    }

    let ratePerSecond = 0;
    if (rates.length > 0) {
      let weightedSum = 0;
      let weightTotal = 0;
      for (let i = 0; i < rates.length; i++) {
        const w = i + 1;
        weightedSum += rates[i] * w;
        weightTotal += w;
      }
      ratePerSecond = weightedSum / weightTotal;
    }
    const ratePerMinute = ratePerSecond * 60;

    // Statistical Z-Score against baseline & rolling dispersion
    const adcValues = recentPoints.map((p) => p.adc);
    const mean = adcValues.reduce((a, b) => a + b, 0) / adcValues.length;
    const stdDev = Math.max(
      12, // Minimum noise floor so clean-air jitter doesn't cause false Z-spikes
      Math.sqrt(adcValues.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / adcValues.length)
    );
    const referenceMean = baseline > 50 ? Math.min(mean, baseline + 30) : mean;
    const zScore = Math.max(0, (currentAdc - referenceMean) / stdDev);

    // Trend classification
    let trend: 'rising_fast' | 'rising' | 'stable' | 'falling' | 'falling_fast';
    if (ratePerMinute > 100) trend = 'rising_fast';
    else if (ratePerMinute > 20) trend = 'rising';
    else if (ratePerMinute < -100) trend = 'falling_fast';
    else if (ratePerMinute < -20) trend = 'falling';
    else trend = 'stable';

    const remaining = threshold - currentAdc;
    const secondsToThreshold = ratePerSecond > 0.5 ? remaining / ratePerSecond : Infinity;

    // Warning level (triggers early on either fast climb OR statistical Z-score micro-leak)
    let warningLevel: 'none' | 'micro_leak' | 'watch' | 'imminent' | 'active';
    if (currentAdc >= threshold) warningLevel = 'active';
    else if (secondsToThreshold < 15) warningLevel = 'imminent';
    else if (secondsToThreshold < 60) warningLevel = 'watch';
    else if (zScore >= 3.0 && currentAdc > baseline + 80) warningLevel = 'micro_leak';
    else warningLevel = 'none';

    // Derivative Shape / Leak Fingerprint Signature
    let leakSignature = 'Clean Air Steady State';
    if (ratePerMinute > 180) {
      leakSignature = 'Sharp Transient Burst (Lighter / Aerosol)';
    } else if (ratePerMinute > 35) {
      leakSignature = 'Sustained Pressurized Leak Climb';
    } else if (zScore >= 2.8 && currentAdc > baseline + 60) {
      leakSignature = 'Slow Micro-Leak / Diffusion Creep';
    } else if (ratePerMinute < -35) {
      leakSignature = 'Active Ventilation / Purge Decay';
    }

    const volatility =
      rates.length > 0
        ? Math.sqrt(
            rates.reduce((sum, r) => sum + Math.pow(r - ratePerSecond, 2), 0) / rates.length
          )
        : 0;

    return {
      ratePerMinute: Math.round(ratePerMinute),
      trend,
      secondsToThreshold: Math.round(secondsToThreshold),
      warningLevel,
      zScore: Math.round(zScore * 10) / 10,
      leakSignature,
      recentMax: Math.max(...adcValues),
      recentMin: Math.min(...adcValues),
      volatility: Math.round(volatility * 10) / 10,
    };
  }, [history, threshold, currentAdc, baseline]);

  const trendConfig = {
    rising_fast: { icon: ArrowUp, label: 'Rapidly Rising', color: 'text-[#9E4A3B]', bg: 'bg-[#9E4A3B]/10' },
    rising: { icon: TrendingUp, label: 'Climbing', color: 'text-[#D97706]', bg: 'bg-[#D97706]/10' },
    stable: { icon: ShieldCheck, label: 'Stable', color: 'text-[#2E5A44]', bg: 'bg-[#2E5A44]/10' },
    falling: { icon: TrendingDown, label: 'Decreasing', color: 'text-[#4E8168]', bg: 'bg-[#4E8168]/10' },
    falling_fast: { icon: TrendingDown, label: 'Purging Fast', color: 'text-[#2E5A44]', bg: 'bg-[#2E5A44]/10' },
  };

  const trend = trendConfig[analysis.trend];
  const TrendIcon = trend.icon;

  return (
    <div
      className={`bg-white rounded-3xl p-6 border shadow-xs transition-all hover:shadow-md space-y-4 ${
        analysis.warningLevel === 'imminent' || analysis.warningLevel === 'active'
          ? 'border-[#9E4A3B]/40 ring-2 ring-[#9E4A3B]/20'
          : analysis.warningLevel === 'watch' || analysis.warningLevel === 'micro_leak'
          ? 'border-[#D97706]/40'
          : 'border-[#EAE4D9]/80'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-[#F2ECE4]">
        <div className="flex items-center space-x-3">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
              analysis.warningLevel === 'imminent' || analysis.warningLevel === 'active'
                ? 'bg-[#FBE4E0] text-[#9E4A3B] animate-pulse'
                : analysis.warningLevel === 'watch' || analysis.warningLevel === 'micro_leak'
                ? 'bg-[#FDF0D1] text-[#D97706]'
                : 'bg-[#F6F2EC] text-[#9E4A3B]'
            }`}
          >
            <Zap className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <h3 className="font-extrabold text-[#1A1D20] text-base tracking-tight">
              Predictive Warning &amp; Z-Score
            </h3>
            <p className="text-xs text-aeris-textMuted mt-0.5">
              ΔAdc/Δt trajectory &amp; statistical micro-leak anomaly detector
            </p>
          </div>
        </div>
        <div className={`px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase flex items-center space-x-1 ${trend.bg} ${trend.color}`}>
          <TrendIcon className="w-3 h-3" />
          <span>{trend.label}</span>
        </div>
      </div>

      {/* Main Metrics */}
      <div className="grid grid-cols-3 gap-4">
        <div className="text-center p-3 rounded-2xl bg-[#FAF7F2]">
          <div
            className={`text-2xl font-black tracking-tight ${
              Math.abs(analysis.ratePerMinute) > 100
                ? 'text-[#9E4A3B]'
                : Math.abs(analysis.ratePerMinute) > 30
                ? 'text-[#D97706]'
                : 'text-[#1A1D20]'
            }`}
          >
            {analysis.ratePerMinute > 0 ? '+' : ''}
            {analysis.ratePerMinute}
          </div>
          <div className="text-[10px] font-bold text-[#6C7177] mt-0.5">ADC/min</div>
        </div>

        <div className="text-center p-3 rounded-2xl bg-[#FAF7F2]">
          <div
            className={`text-2xl font-black tracking-tight ${
              analysis.secondsToThreshold < 15
                ? 'text-[#9E4A3B] animate-pulse'
                : analysis.secondsToThreshold < 60
                ? 'text-[#D97706]'
                : 'text-[#1A1D20]'
            }`}
          >
            {analysis.secondsToThreshold === Infinity || analysis.secondsToThreshold > 3600
              ? '—'
              : analysis.secondsToThreshold < 60
              ? `${analysis.secondsToThreshold}s`
              : `${Math.round(analysis.secondsToThreshold / 60)}m`}
          </div>
          <div className="text-[10px] font-bold text-[#6C7177] mt-0.5">
            {analysis.secondsToThreshold === Infinity || analysis.secondsToThreshold > 3600 ? 'No Risk' : 'To Alarm'}
          </div>
        </div>

        <div className="text-center p-3 rounded-2xl bg-[#FAF7F2]">
          <div
            className={`text-2xl font-black tracking-tight ${
              analysis.zScore >= 3.0 ? 'text-[#9E4A3B]' : analysis.zScore >= 2.0 ? 'text-[#D97706]' : 'text-[#1A1D20]'
            }`}
          >
            {analysis.zScore.toFixed(1)}σ
          </div>
          <div className="text-[10px] font-bold text-[#6C7177] mt-0.5">Z-Score Anomaly</div>
        </div>
      </div>

      {/* Leak Fingerprint Classification Pill */}
      <div className="px-3.5 py-2.5 rounded-2xl bg-[#FAF7F2] border border-[#EAE4D9]/70 flex items-center justify-between text-xs">
        <span className="font-bold text-[#6C7177] flex items-center space-x-1.5">
          <Activity className="w-3.5 h-3.5 text-[#9E4A3B]" />
          <span>Waveform Signature:</span>
        </span>
        <span className="font-extrabold text-[#1A1D20]">{analysis.leakSignature}</span>
      </div>

      {/* Warning Banners */}
      {analysis.warningLevel === 'imminent' && (
        <div className="p-3 rounded-2xl bg-[#FDF2F0] border border-[#F0BCB4] text-[#9E4A3B] text-xs font-bold flex items-center space-x-2 animate-pulse">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            IMMINENT ALARM — Estimated {analysis.secondsToThreshold}s to threshold ({threshold} ADC) at +
            {analysis.ratePerMinute} ADC/min
          </span>
        </div>
      )}

      {(analysis.warningLevel === 'watch' || analysis.warningLevel === 'micro_leak') && (
        <div className="p-3 rounded-2xl bg-[#FEF9EE] border border-[#F7E1AE] text-[#D97706] text-xs font-bold flex items-center space-x-2">
          <Clock className="w-4 h-4 shrink-0" />
          <span>
            {analysis.warningLevel === 'micro_leak'
              ? `Statistical micro-leak detected (${analysis.zScore}σ above baseline) before threshold.`
              : `Rising gas trend detected (~${Math.round(analysis.secondsToThreshold / 60)}m to threshold).`}
          </span>
        </div>
      )}

      <div className="flex justify-between text-[10px] text-[#6C7177] font-medium pt-2 border-t border-[#F2ECE4]">
        <span>Window Range: {analysis.recentMin} – {analysis.recentMax} ADC</span>
        <span>Noise σ: ±{analysis.volatility} ADC/s</span>
        <span>Samples: {history.length}</span>
      </div>
    </div>
  );
};

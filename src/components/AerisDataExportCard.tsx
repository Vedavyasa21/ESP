import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  BarChart3,
  Activity,
  Heart,
  AlertTriangle,
  Clock,
  TrendingUp,
  Printer,
  BellRing,
  Check,
  Send,
} from 'lucide-react';
import { ReadingHistoryPoint, SensorNode } from '../types';

interface AerisDataExportCardProps {
  history: ReadingHistoryPoint[];
  sensors: SensorNode[];
  threshold: number;
  currentAdc: number;
  baseline: number;
  sessionStartTime: number;
}

export const AerisDataExportCard: React.FC<AerisDataExportCardProps> = ({
  history,
  sensors,
  threshold,
  currentAdc,
  baseline,
  sessionStartTime,
}) => {
  const [exportStatus, setExportStatus] = useState<string>('');
  const [ntfyTopic, setNtfyTopic] = useState<string>(() => {
    try {
      return localStorage.getItem('aeris_ntfy_topic') || '';
    } catch {
      return '';
    }
  });
  const [autoPushEnabled, setAutoPushEnabled] = useState<boolean>(false);
  const [pushStatus, setPushStatus] = useState<string>('');
  const lastPushAtRef = useRef<number>(0);

  const handleTopicChange = (val: string) => {
    setNtfyTopic(val);
    try {
      localStorage.setItem('aeris_ntfy_topic', val);
    } catch {}
  };

  const sendMobilePush = async (isTest: boolean) => {
    const cleanTopic = ntfyTopic.trim();
    if (!cleanTopic) {
      setPushStatus('Enter a topic name first');
      setTimeout(() => setPushStatus(''), 2500);
      return;
    }
    try {
      const title = isTest ? 'AERIS Test Alert' : 'CRITICAL GAS LEAK DETECTED';
      const body = isTest
        ? `Test from AERIS Monitor. Current MQ-2: ${currentAdc} ADC (Baseline: ${baseline}).`
        : `EVACUATE/VENTILATE: MQ-2 reading reached ${currentAdc} ADC (Threshold: ${threshold} ADC, +${Math.max(0, currentAdc - baseline)} above baseline).`;

      await fetch(`https://ntfy.sh/${encodeURIComponent(cleanTopic)}`, {
        method: 'POST',
        headers: {
          Title: title,
          Priority: isTest ? 'default' : 'urgent',
          Tags: isTest ? 'white_check_mark' : 'rotating_light,warning',
        },
        body,
      });
      setPushStatus(isTest ? 'Test alert sent!' : 'Emergency push sent!');
      setTimeout(() => setPushStatus(''), 3000);
    } catch {
      setPushStatus('Failed to reach ntfy.sh');
      setTimeout(() => setPushStatus(''), 3000);
    }
  };

  // Auto-dispatch mobile push notification when threshold is crossed (30s cooldown)
  useEffect(() => {
    if (autoPushEnabled && ntfyTopic.trim() && currentAdc >= threshold) {
      const now = Date.now();
      if (now - lastPushAtRef.current > 30000) {
        lastPushAtRef.current = now;
        sendMobilePush(false);
      }
    }
  }, [autoPushEnabled, ntfyTopic, currentAdc, threshold]);

  // Session analytics
  const stats = useMemo(() => {
    const adcValues = history.map((h) => h.adc).filter((v) => v > 50);
    if (adcValues.length === 0) {
      return {
        totalSamples: 0,
        sessionDuration: '0m',
        min: currentAdc,
        max: currentAdc,
        avg: currentAdc,
        stdDev: 0,
        alarmEvents: 0,
        peakTime: '—',
        healthScore: 100,
        healthLabel: 'Excellent',
        healthColor: 'text-[#2E5A44]',
        baselineDrift: 0,
      };
    }

    const min = Math.min(...adcValues);
    const max = Math.max(...adcValues);
    const avg = Math.round(adcValues.reduce((a, b) => a + b, 0) / adcValues.length);
    const variance = adcValues.reduce((sum, v) => sum + Math.pow(v - avg, 2), 0) / adcValues.length;
    const stdDev = Math.round(Math.sqrt(variance));

    let alarmEvents = 0;
    for (let i = 1; i < adcValues.length; i++) {
      if (adcValues[i] >= threshold && adcValues[i - 1] < threshold) {
        alarmEvents++;
      }
    }

    const peakIdx = history.findIndex((h) => h.adc === max);
    const peakTime = peakIdx >= 0 ? history[peakIdx].timeLabel : '—';

    const durationMs = Date.now() - sessionStartTime;
    const durationMin = Math.round(durationMs / 60000);
    const sessionDuration =
      durationMin >= 60 ? `${Math.floor(durationMin / 60)}h ${durationMin % 60}m` : `${durationMin}m`;

    const firstQuarter = adcValues.slice(0, Math.max(1, Math.floor(adcValues.length / 4)));
    const lastQuarter = adcValues.slice(-Math.max(1, Math.floor(adcValues.length / 4)));
    const earlyAvg = firstQuarter.reduce((a, b) => a + b, 0) / firstQuarter.length;
    const lateAvg = lastQuarter.reduce((a, b) => a + b, 0) / lastQuarter.length;
    const baselineDrift = Math.round(lateAvg - earlyAvg);

    let healthScore = 100;
    healthScore -= Math.min(20, stdDev / 10);
    healthScore -= Math.min(20, Math.abs(baselineDrift) / 5);
    healthScore -= alarmEvents * 5;
    healthScore -= max >= 3800 ? 15 : 0;
    healthScore = Math.round(Math.max(0, Math.min(100, healthScore)));

    let healthLabel: string;
    let healthColor: string;
    if (healthScore >= 85) {
      healthLabel = 'Excellent';
      healthColor = 'text-[#2E5A44]';
    } else if (healthScore >= 65) {
      healthLabel = 'Good';
      healthColor = 'text-[#4E8168]';
    } else if (healthScore >= 40) {
      healthLabel = 'Fair';
      healthColor = 'text-[#D97706]';
    } else {
      healthLabel = 'Inspect Sensor';
      healthColor = 'text-[#9E4A3B]';
    }

    return {
      totalSamples: adcValues.length,
      sessionDuration,
      min,
      max,
      avg,
      stdDev,
      alarmEvents,
      peakTime,
      healthScore,
      healthLabel,
      healthColor,
      baselineDrift,
    };
  }, [history, threshold, sessionStartTime, currentAdc]);

  const handleExportCSV = () => {
    const header = 'Timestamp,TimeLabel,ADC,Threshold,Voltage_V,PPM_Estimate\n';
    const rows = history
      .map((h) => {
        const voltage = ((h.adc / 4095) * 3.3).toFixed(3);
        const vOut = (h.adc / 4095) * 3.3;
        const Rs = vOut > 0.01 ? (10 * (5 - vOut)) / vOut : 999;
        const vOutClean = (Math.max(100, baseline) / 4095) * 3.3;
        const RsClean = vOutClean > 0.01 ? (10 * (5 - vOutClean)) / vOutClean : 50;
        const R0 = RsClean / 9.8;
        const ratio = R0 > 0 ? Rs / R0 : 9.8;
        const logPPM = (Math.log10(Math.max(0.01, ratio)) - 1.3) / -0.47;
        const ppm = Math.round(Math.max(0, Math.min(50000, Math.pow(10, logPPM))));
        return `${new Date(h.timestamp).toISOString()},${h.timeLabel},${h.adc},${h.threshold},${voltage},${ppm}`;
      })
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `aeris-gas-data-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setExportStatus('Exported!');
    setTimeout(() => setExportStatus(''), 2000);
  };

  const handlePrintReport = () => {
    const sensor = sensors[0];
    const reportHtml = `
      <html>
      <head><title>AERIS Gas Safety Compliance Report</title>
      <style>
        body { font-family: system-ui, sans-serif; padding: 40px; color: #1A1D20; }
        h1 { color: #9E4A3B; border-bottom: 2px solid #EAE4D9; padding-bottom: 10px; }
        .metric { display: inline-block; margin: 10px 20px 10px 0; padding: 15px; background: #FAF7F2; border-radius: 12px; min-width: 120px; text-align: center; }
        .metric .value { font-size: 28px; font-weight: 900; }
        .metric .label { font-size: 11px; color: #6C7177; margin-top: 4px; }
        .health { font-size: 24px; font-weight: 900; }
        table { width: 100%; border-collapse: collapse; margin-top: 20px; }
        th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid #EAE4D9; font-size: 13px; }
        th { background: #FAF7F2; font-weight: 700; }
        .footer { margin-top: 40px; color: #6C7177; font-size: 11px; border-top: 1px solid #EAE4D9; padding-top: 10px; }
      </style>
      </head>
      <body>
        <h1>AERIS Gas Safety Compliance Report</h1>
        <p><strong>Generated:</strong> ${new Date().toLocaleString()}</p>
        <p><strong>Sensor Node:</strong> ${sensor?.name || 'MQ-2'} (GPIO ${sensor?.pin || 34}) | <strong>Live ADC:</strong> ${currentAdc}</p>
        <p><strong>Session Duration:</strong> ${stats.sessionDuration} • <strong>Samples:</strong> ${stats.totalSamples}</p>
        <h2>Sensor Health Index</h2>
        <p class="health" style="color: ${stats.healthScore >= 65 ? '#2E5A44' : '#9E4A3B'}">${stats.healthScore}/100 — ${stats.healthLabel}</p>
        <h2>Session Statistics</h2>
        <div>
          <div class="metric"><div class="value">${stats.min}</div><div class="label">MIN ADC</div></div>
          <div class="metric"><div class="value">${stats.avg}</div><div class="label">AVG ADC</div></div>
          <div class="metric"><div class="value">${stats.max}</div><div class="label">MAX ADC</div></div>
          <div class="metric"><div class="value">${stats.stdDev}</div><div class="label">STD DEV</div></div>
          <div class="metric"><div class="value">${stats.alarmEvents}</div><div class="label">ALARM EVENTS</div></div>
          <div class="metric"><div class="value">${stats.baselineDrift > 0 ? '+' : ''}${stats.baselineDrift}</div><div class="label">DRIFT</div></div>
        </div>
        <h2>Telemetry Log (Last ${Math.min(50, history.length)} Readings)</h2>
        <table>
          <tr><th>#</th><th>Time</th><th>ADC</th><th>Voltage</th><th>Threshold</th><th>Status</th></tr>
          ${history
            .slice(-50)
            .map(
              (h, i) => `
            <tr>
              <td>${i + 1}</td>
              <td>${h.timeLabel}</td>
              <td>${h.adc}</td>
              <td>${((h.adc / 4095) * 3.3).toFixed(2)}V</td>
              <td>${h.threshold}</td>
              <td>${h.adc >= h.threshold ? 'ALARM' : 'SAFE'}</td>
            </tr>
          `
            )
            .join('')}
        </table>
        <div class="footer">
          <p>Generated by AERIS Gas Monitoring System • ESP32 + MQ-2 Precision Node</p>
        </div>
      </body></html>
    `;

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(reportHtml);
      printWindow.document.close();
      printWindow.print();
    }
  };

  return (
    <div className="bg-white rounded-3xl p-6 border border-[#EAE4D9]/80 shadow-xs transition-all hover:shadow-md space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#F2ECE4]">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-2xl bg-[#F6F2EC] flex items-center justify-center text-[#9E4A3B]">
            <BarChart3 className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div>
            <h3 className="font-extrabold text-[#1A1D20] text-base tracking-tight">
              Session Analytics, Export &amp; Instant Phone Push
            </h3>
            <p className="text-xs text-aeris-textMuted mt-0.5">
              {stats.totalSamples} samples • {stats.sessionDuration} session • Live {currentAdc} ADC
            </p>
          </div>
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={handleExportCSV}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#9E4A3B] text-white hover:bg-[#853C2E] flex items-center space-x-1.5 transition-all cursor-pointer shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exportStatus || 'Export CSV'}</span>
          </button>
          <button
            onClick={handlePrintReport}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#FAF7F2] text-[#1A1D20] border border-[#EAE4D9] hover:bg-[#F2ECE4] flex items-center space-x-1.5 transition-all cursor-pointer shadow-xs"
          >
            <Printer className="w-3.5 h-3.5 text-[#9E4A3B]" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* Sensor Health Score */}
      <div className="flex items-center justify-between p-4 rounded-2xl bg-[#FAF7F2] border border-[#EAE4D9]/50">
        <div className="flex items-center space-x-3">
          <Heart className={`w-6 h-6 ${stats.healthColor}`} />
          <div>
            <div className="text-sm font-bold text-[#1A1D20]">MQ-2 Sensor Health Score</div>
            <div className="text-[10px] text-aeris-textMuted">
              Computed from signal variance (σ), baseline drift, saturation &amp; alarm frequency
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className={`text-3xl font-black tracking-tight ${stats.healthColor}`}>
            {stats.healthScore}
          </div>
          <div className={`text-[10px] font-bold ${stats.healthColor}`}>{stats.healthLabel}</div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
        {[
          { label: 'MIN', value: stats.min, icon: Activity },
          { label: 'AVG', value: stats.avg, icon: TrendingUp },
          { label: 'MAX', value: stats.max, icon: Activity, isMax: true },
          { label: 'STD DEV', value: `±${stats.stdDev}`, icon: BarChart3 },
          { label: 'ALARMS', value: stats.alarmEvents, icon: AlertTriangle, isAlarm: stats.alarmEvents > 0 },
          { label: 'DRIFT', value: `${stats.baselineDrift > 0 ? '+' : ''}${stats.baselineDrift}`, icon: Clock },
        ].map((s, i) => (
          <div key={i} className="text-center p-2.5 rounded-xl bg-[#FAF7F2]">
            <s.icon
              className={`w-3.5 h-3.5 mx-auto mb-1 ${
                s.isAlarm ? 'text-[#9E4A3B]' : s.isMax ? 'text-[#D97706]' : 'text-[#6C7177]'
              }`}
            />
            <div className={`text-lg font-black tracking-tight ${s.isAlarm ? 'text-[#9E4A3B]' : 'text-[#1A1D20]'}`}>
              {s.value}
            </div>
            <div className="text-[9px] font-bold text-[#6C7177] mt-0.5">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Instant Mobile Push Alert (ntfy.sh - zero API key required) */}
      <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#EAE4D9] space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <BellRing className="w-4 h-4 text-[#9E4A3B]" />
            <span className="text-xs font-bold text-[#1A1D20]">
              Instant Phone Push Alerts (via ntfy.sh — Free, No API Key)
            </span>
          </div>
          <label className="flex items-center space-x-2 text-[11px] font-bold text-[#1A1D20] cursor-pointer">
            <input
              type="checkbox"
              checked={autoPushEnabled}
              onChange={(e) => setAutoPushEnabled(e.target.checked)}
              className="rounded accent-[#9E4A3B]"
            />
            <span>Auto-Alert Phone on Gas Leak</span>
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={ntfyTopic}
            onChange={(e) => handleTopicChange(e.target.value)}
            placeholder="Enter unique ntfy topic (e.g. aeris-gas-home-2026)"
            className="flex-1 px-3 py-1.5 rounded-xl bg-white border border-[#EAE4D9] text-xs font-mono text-[#1A1D20] focus:outline-none focus:border-[#9E4A3B]"
          />
          <button
            onClick={() => sendMobilePush(true)}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#1A1D20] text-white hover:bg-black flex items-center justify-center space-x-1.5 transition-all cursor-pointer shrink-0"
          >
            {pushStatus ? <Check className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
            <span>{pushStatus || 'Send Test Push'}</span>
          </button>
        </div>
        <p className="text-[10px] text-[#6C7177]">
          Install the free <strong>ntfy</strong> app on Android/iOS and subscribe to your topic name above to receive instant emergency alerts on your phone.
        </p>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between text-[10px] text-[#6C7177] font-medium pt-1">
        <span className="flex items-center space-x-1">
          <Clock className="w-3 h-3" />
          <span>Peak Reading at {stats.peakTime}</span>
        </span>
        <span>Baseline: {baseline} ADC • Threshold: {threshold} ADC</span>
      </div>
    </div>
  );
};

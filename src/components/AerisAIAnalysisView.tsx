import React, { useState, useEffect } from 'react';
import {
  Bot,
  Sparkles,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Flame,
  CheckCircle2,
  Copy,
  Clock,
  MapPin,
  Server,
  Zap,
  Check,
  FileText,
} from 'lucide-react';
import { OllamaReport, SensorNode, ReadingHistoryPoint } from '../types';
import { ollamaService, OllamaHealthStatus } from '../services/ollamaClient';

interface AerisAIAnalysisViewProps {
  sensors: SensorNode[];
  history: ReadingHistoryPoint[];
  threshold: number;
  latestReport: OllamaReport | null;
  reportHistory: OllamaReport[];
  isAnalyzing: boolean;
  onRunAnalysis: (model?: string) => Promise<void>;
  onTriggerSpike?: () => void;
}

export const AerisAIAnalysisView: React.FC<AerisAIAnalysisViewProps> = ({
  sensors,
  history,
  threshold,
  latestReport,
  reportHistory,
  isAnalyzing,
  onRunAnalysis,
  onTriggerSpike,
}) => {
  const [ollamaStatus, setOllamaStatus] = useState<OllamaHealthStatus>({
    online: false,
    activeEndpoint: 'http://localhost:11434',
    latencyMs: 0,
    models: ['qwen2.5:7b'],
  });
  const [selectedModel, setSelectedModel] = useState<string>('qwen2.5:7b');
  const [copied, setCopied] = useState<boolean>(false);
  const [autoAnalyze, setAutoAnalyze] = useState<boolean>(false);
  const [customEndpoint, setCustomEndpoint] = useState<string>('http://localhost:11434');

  // Check Ollama health periodically
  useEffect(() => {
    let isMounted = true;
    const check = async () => {
      try {
        const status = await ollamaService.checkHealth(customEndpoint);
        if (isMounted) {
          setOllamaStatus(status);
          if (status.models.length > 0 && !status.models.includes(selectedModel)) {
            setSelectedModel(status.models[0]);
          }
        }
      } catch {
        if (isMounted) {
          setOllamaStatus((prev) => ({ ...prev, online: false }));
        }
      }
    };

    check();
    const interval = setInterval(check, 10000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [customEndpoint, selectedModel]);

  // Handle Auto-Analyze timer
  useEffect(() => {
    if (!autoAnalyze) return;
    const interval = setInterval(() => {
      if (!isAnalyzing) {
        onRunAnalysis(selectedModel);
      }
    }, 15000); // 15 seconds matching Python script
    return () => clearInterval(interval);
  }, [autoAnalyze, isAnalyzing, onRunAnalysis, selectedModel]);

  const handleCopyReport = () => {
    if (!latestReport) return;
    const content = `AERIS GAS SAFETY REPORT (${latestReport.timestamp})
Model: ${latestReport.model}
Risk Level: ${latestReport.riskLevel}
Trend: ${latestReport.trend}

SUMMARY:
${latestReport.summary}

LOCATIONS:
${latestReport.locations.map((l) => `- ${l.location}: ${l.adc} ADC (${l.risk}) - ${l.observation}`).join('\n')}

SAFETY PRECAUTIONS:
${latestReport.precautions.map((p, i) => `${i + 1}. ${p}`).join('\n')}

FULL ANALYSIS:
${latestReport.explanation}`;

    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const s1 = sensors.find((s) => s.id === 's1') || sensors[0];
  const s2 = sensors.find((s) => s.id === 's2') || sensors[1];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header / Banner */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#EAE4D9]/80 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div className="flex items-start space-x-4">
          <div className="w-14 h-14 rounded-3xl bg-linear-to-br from-[#9E4A3B] to-[#C16252] flex items-center justify-center text-white shadow-md shadow-[#9E4A3B]/20 shrink-0">
            <Bot className="w-8 h-8" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-2xl font-extrabold text-[#1A1D20] tracking-tight">
                Ollama AI Gas Safety Intelligence
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#EDE7DF] text-[#7A362B]">
                Local LLM
              </span>
            </div>
            <p className="text-sm text-aeris-textSecondary mt-1 max-w-2xl leading-relaxed">
              Real-time atmospheric analysis powered by local Ollama ({selectedModel}). Synthesizes multi-location telemetry, detects gas diffusion patterns, and formulates emergency countermeasures.
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => onRunAnalysis(selectedModel)}
            disabled={isAnalyzing}
            className={`px-5 py-3 rounded-2xl font-extrabold text-sm flex items-center space-x-2 transition-all shadow-sm cursor-pointer ${
              isAnalyzing
                ? 'bg-aeris-cardBg text-aeris-textMuted cursor-not-allowed'
                : 'bg-[#9E4A3B] text-white hover:bg-[#853C2E] active:scale-98'
            }`}
          >
            {isAnalyzing ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Running AI Diagnosis...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Analyze Telemetry Now</span>
              </>
            )}
          </button>

          {onTriggerSpike && (
            <button
              onClick={onTriggerSpike}
              className="px-4 py-3 rounded-2xl font-bold text-xs bg-[#FAF7F2] text-[#9E4A3B] border border-[#EAE4D9] hover:bg-[#F4ECE3] transition-all cursor-pointer"
            >
              Simulate Gas Spike
            </button>
          )}
        </div>
      </div>

      {/* Ollama Server Status & Live Sensor Telemetry Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Ollama Status Card */}
        <div className="bg-white rounded-3xl p-5 border border-[#EAE4D9]/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center space-x-2">
                <Server className="w-4 h-4 text-[#9E4A3B]" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-aeris-textMuted">
                  Local Ollama Daemon
                </span>
              </div>
              <div className="flex items-center space-x-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    ollamaStatus.online ? 'bg-emerald-500 animate-pulse' : 'bg-red-400'
                  }`}
                />
                <span className="text-xs font-bold text-[#1A1D20]">
                  {ollamaStatus.online ? 'Online' : 'Offline'}
                </span>
              </div>
            </div>

            <div className="text-xs space-y-1.5 text-[#5A6065]">
              <div className="flex justify-between items-center">
                <span>Endpoint:</span>
                <input
                  type="text"
                  value={customEndpoint}
                  onChange={(e) => setCustomEndpoint(e.target.value)}
                  className="font-mono text-[10px] text-[#1A1D20] bg-[#FAF7F2] border border-[#EAE4D9] rounded px-1.5 py-0.5 max-w-[150px] text-right"
                  title="Configure local Ollama URL (e.g. http://localhost:11434)"
                />
              </div>
              <div className="flex justify-between">
                <span>Ping Latency:</span>
                <span className="font-bold text-[#1A1D20]">{ollamaStatus.latencyMs} ms</span>
              </div>
              <div className="flex justify-between">
                <span>History Context:</span>
                <span className="font-bold text-[#1A1D20]">{history.length} samples</span>
              </div>
              <div className="flex justify-between items-center pt-1">
                <span>Active Model:</span>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="bg-[#FAF7F2] border border-[#EAE4D9] rounded-xl px-2 py-1 text-xs font-bold text-[#1A1D20] cursor-pointer outline-hidden"
                >
                  {ollamaStatus.models.length > 0 ? (
                    ollamaStatus.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))
                  ) : (
                    <option value="qwen2.5:7b">qwen2.5:7b</option>
                  )}
                </select>
              </div>
            </div>
          </div>

          <div className="pt-3 mt-3 border-t border-[#F2ECE4] flex items-center justify-between">
            <label className="flex items-center space-x-2 text-xs font-bold text-[#1A1D20] cursor-pointer">
              <input
                type="checkbox"
                checked={autoAnalyze}
                onChange={(e) => setAutoAnalyze(e.target.checked)}
                className="rounded accent-[#9E4A3B] w-3.5 h-3.5"
              />
              <span>Auto-analyze every 15s</span>
            </label>
            {autoAnalyze && (
              <span className="text-[10px] font-bold text-[#9E4A3B] animate-pulse">
                Active
              </span>
            )}
          </div>
        </div>

        {/* Location 1 Telemetry Snapshot */}
        <div className="bg-white rounded-3xl p-5 border border-[#EAE4D9]/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center space-x-1.5">
                <MapPin className="w-4 h-4 text-[#9E4A3B]" />
                <span className="text-xs font-bold text-[#1A1D20]">
                  {s1?.name || 'Sensor 1 (Kitchen)'}
                </span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  (s1?.adc || 0) >= threshold
                    ? 'bg-[#FBE4E0] text-[#9E4A3B]'
                    : 'bg-[#EAE4D9] text-[#2E5A44]'
                }`}
              >
                {(s1?.adc || 0) >= threshold ? 'Alarm' : 'Normal'}
              </span>
            </div>
            <div className="text-2xl font-black text-[#1A1D20] tracking-tight">
              {(s1?.adc || 0).toLocaleString()} <span className="text-xs font-normal text-aeris-textMuted">ADC</span>
            </div>
            <p className="text-xs text-[#71787E] mt-1">
              Voltage: {s1?.sensorVoltage ? `${s1.sensorVoltage.toFixed(2)} V` : `${(((s1?.adc || 0) / 4095) * 3.3).toFixed(2)} V`} (GPIO {s1?.pin || 34})
            </p>
          </div>
          <div className="text-[11px] font-medium text-aeris-textMuted pt-2 border-t border-[#F2ECE4]">
            Zone: {s1?.location || 'Kitchen / Cooking Area'}
          </div>
        </div>

        {/* Location 2 Telemetry Snapshot */}
        <div className="bg-white rounded-3xl p-5 border border-[#EAE4D9]/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center space-x-1.5">
                <MapPin className="w-4 h-4 text-[#D97706]" />
                <span className="text-xs font-bold text-[#1A1D20]">
                  {s2?.name || 'Sensor 2 (Living Room)'}
                </span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  (s2?.adc || 0) >= threshold
                    ? 'bg-[#FBE4E0] text-[#9E4A3B]'
                    : 'bg-[#EAE4D9] text-[#2E5A44]'
                }`}
              >
                {(s2?.adc || 0) >= threshold ? 'Alarm' : 'Normal'}
              </span>
            </div>
            <div className="text-2xl font-black text-[#1A1D20] tracking-tight">
              {(s2?.adc || 0).toLocaleString()} <span className="text-xs font-normal text-aeris-textMuted">ADC</span>
            </div>
            <p className="text-xs text-[#71787E] mt-1">
              Voltage: {s2?.sensorVoltage ? `${s2.sensorVoltage.toFixed(2)} V` : `${(((s2?.adc || 0) / 4095) * 3.3).toFixed(2)} V`} (GPIO {s2?.pin || 35})
            </p>
          </div>
          <div className="text-[11px] font-medium text-aeris-textMuted pt-2 border-t border-[#F2ECE4]">
            Zone: {s2?.location || 'Living Room / Cylinder Storage'}
          </div>
        </div>
      </div>

      {/* Latest AI Analysis Report Display */}
      {latestReport ? (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#EAE4D9]/80 shadow-xs space-y-6">
          {/* Report Top Meta & Risk Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-[#F2ECE4]">
            <div className="flex items-center space-x-3">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black ${
                  latestReport.riskLevel === 'CRITICAL'
                    ? 'bg-[#9E4A3B] text-white'
                    : latestReport.riskLevel === 'HAZARDOUS'
                    ? 'bg-[#D97706] text-white'
                    : latestReport.riskLevel === 'ELEVATED'
                    ? 'bg-[#F59E0B]/20 text-[#D97706]'
                    : 'bg-[#2E5A44]/15 text-[#2E5A44]'
                }`}
              >
                {latestReport.riskLevel === 'CRITICAL' ? (
                  <Flame className="w-6 h-6 animate-pulse" />
                ) : latestReport.riskLevel === 'HAZARDOUS' || latestReport.riskLevel === 'ELEVATED' ? (
                  <AlertTriangle className="w-6 h-6" />
                ) : (
                  <ShieldCheck className="w-6 h-6" />
                )}
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider ${
                      latestReport.riskLevel === 'CRITICAL'
                        ? 'bg-[#9E4A3B] text-white'
                        : latestReport.riskLevel === 'HAZARDOUS'
                        ? 'bg-[#D97706] text-white'
                        : latestReport.riskLevel === 'ELEVATED'
                        ? 'bg-[#FDF0D1] text-[#D97706]'
                        : 'bg-[#2E5A44]/10 text-[#2E5A44]'
                    }`}
                  >
                    Risk Level: {latestReport.riskLevel}
                  </span>
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold uppercase bg-[#FAF7F2] text-[#5A6065] border border-[#EAE4D9]">
                    Trend: {latestReport.trend}
                  </span>
                </div>
                <div className="text-xs text-aeris-textMuted mt-1 flex items-center space-x-2">
                  <Clock className="w-3.5 h-3.5 inline" />
                  <span>Report generated at {latestReport.timestamp}</span>
                  <span>•</span>
                  <span>Model: {latestReport.model}</span>
                </div>
              </div>
            </div>

            <button
              onClick={handleCopyReport}
              className="self-start sm:self-auto px-4 py-2 rounded-xl text-xs font-bold bg-[#FAF7F2] hover:bg-[#F2ECE4] text-[#1A1D20] border border-[#EAE4D9] flex items-center space-x-1.5 transition-all cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-600">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Report</span>
                </>
              )}
            </button>
          </div>

          {/* Executive Summary */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-aeris-textMuted mb-2">
              Executive AI Summary
            </h4>
            <p className="text-base text-[#1A1D20] font-medium leading-relaxed bg-[#FAF7F2] p-4 rounded-2xl border border-[#EAE4D9]">
              {latestReport.summary}
            </p>
          </div>

          {/* Location Differential Breakdown */}
          {latestReport.locations && latestReport.locations.length > 0 && (
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-aeris-textMuted mb-3">
                Multi-Location Environmental Analysis
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {latestReport.locations.map((loc, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-2xl border border-[#EAE4D9] bg-[#FAF7F2] space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#1A1D20]">{loc.location}</span>
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                          loc.risk === 'CRITICAL'
                            ? 'bg-[#9E4A3B] text-white'
                            : loc.risk === 'ELEVATED'
                            ? 'bg-[#D97706] text-white'
                            : 'bg-[#2E5A44]/10 text-[#2E5A44]'
                        }`}
                      >
                        {loc.risk}
                      </span>
                    </div>
                    <div className="text-lg font-black text-[#1A1D20]">
                      {loc.adc} <span className="text-xs font-normal text-[#71787E]">ADC counts</span>
                    </div>
                    <p className="text-xs text-[#5A6065]">{loc.observation}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Actionable Precautions & Emergency Protocols */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-aeris-textMuted mb-3 flex items-center space-x-1.5">
              <Zap className="w-3.5 h-3.5 text-[#9E4A3B]" />
              <span>Recommended Countermeasures & Precautions</span>
            </h4>
            <div className="grid grid-cols-1 gap-2.5">
              {latestReport.precautions.map((precaution, idx) => (
                <div
                  key={idx}
                  className="flex items-start space-x-3 p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#EAE4D9]"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#2E5A44] shrink-0 mt-0.5" />
                  <span className="text-xs text-[#1A1D20] font-medium leading-relaxed">
                    {precaution}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Full Ollama Detailed Explanation */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-aeris-textMuted mb-2 flex items-center space-x-1.5">
              <FileText className="w-3.5 h-3.5" />
              <span>Diagnostic Narrative & Scientific Reasoning</span>
            </h4>
            <div className="p-5 rounded-2xl bg-[#FAF7F2] border border-[#EAE4D9] font-mono text-xs text-[#2A2E33] leading-relaxed whitespace-pre-wrap max-h-96 overflow-y-auto">
              {latestReport.explanation}
            </div>
          </div>
        </div>
      ) : (
        /* Empty State / Initial Trigger Card */
        <div className="bg-white rounded-3xl p-12 border border-[#EAE4D9]/80 shadow-xs text-center space-y-4">
          <div className="w-16 h-16 rounded-3xl bg-[#FAF7F2] border border-[#EAE4D9] text-[#9E4A3B] flex items-center justify-center mx-auto">
            <Sparkles className="w-8 h-8" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-[#1A1D20]">No AI Report Generated Yet</h3>
            <p className="text-xs text-aeris-textSecondary max-w-md mx-auto mt-1">
              Click the button below to initiate real-time gas trend analysis with your local Ollama ({selectedModel}) model.
            </p>
          </div>
          <button
            onClick={() => onRunAnalysis(selectedModel)}
            disabled={isAnalyzing}
            className="px-6 py-3 rounded-2xl font-extrabold text-sm bg-[#9E4A3B] text-white hover:bg-[#853C2E] transition-all cursor-pointer shadow-sm"
          >
            {isAnalyzing ? 'Analyzing with Ollama...' : 'Generate First AI Report'}
          </button>
        </div>
      )}

      {/* Report History Log */}
      {reportHistory.length > 0 && (
        <div className="bg-white rounded-3xl p-6 border border-[#EAE4D9]/80 shadow-xs">
          <h3 className="text-sm font-extrabold text-[#1A1D20] mb-4">
            Generated AI Reports Session History ({reportHistory.length})
          </h3>
          <div className="space-y-3">
            {reportHistory.map((rep) => (
              <div
                key={rep.id}
                className="p-4 rounded-2xl border border-[#EAE4D9] bg-[#FAF7F2] flex items-center justify-between text-xs"
              >
                <div className="flex items-center space-x-3">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      rep.riskLevel === 'CRITICAL'
                        ? 'bg-[#9E4A3B] text-white'
                        : rep.riskLevel === 'ELEVATED'
                        ? 'bg-[#D97706] text-white'
                        : 'bg-[#2E5A44]/10 text-[#2E5A44]'
                    }`}
                  >
                    {rep.riskLevel}
                  </span>
                  <span className="font-bold text-[#1A1D20]">{rep.summary.slice(0, 80)}...</span>
                </div>
                <div className="text-aeris-textMuted flex items-center space-x-2">
                  <span>{rep.timestamp}</span>
                  <span className="font-mono text-[10px] bg-black/5 px-1.5 py-0.5 rounded">
                    {rep.model}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

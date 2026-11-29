import React, { useState, useEffect } from 'react';
import {
  Bot,
  Sparkles,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Flame,
  Copy,
  Clock,
  MapPin,
  Server,
  Zap,
  Check,
  FileText,
  Volume2,
  VolumeX,
  Printer,
  Wind,
  Activity,
  Compass,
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
  onRunAnalysis: (model?: string, customNote?: string, ventilation?: string) => Promise<void>;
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

  // Interactive Scenario & Parameter Inputs
  const [customNote, setCustomNote] = useState<string>('');
  const [ventilation, setVentilation] = useState<string>('Normal interior ventilation');
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [completedSopIds, setCompletedSopIds] = useState<Set<string>>(new Set());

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
        onRunAnalysis(selectedModel, customNote, ventilation);
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [autoAnalyze, isAnalyzing, onRunAnalysis, selectedModel, customNote, ventilation]);

  // Sync SOP check state when a new report arrives
  useEffect(() => {
    setCompletedSopIds(new Set());
  }, [latestReport?.id]);

  const toggleSopItem = (id: string) => {
    setCompletedSopIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Text-To-Speech Audio Briefing
  const handleToggleAudio = () => {
    if (!('speechSynthesis' in window)) {
      alert('Text-to-speech is not supported by your browser.');
      return;
    }

    if (isPlayingAudio) {
      window.speechSynthesis.cancel();
      setIsPlayingAudio(false);
      return;
    }

    if (!latestReport) return;

    const speechText = `AERIS Gas Safety Briefing. Threat level: ${latestReport.riskLevel}. Gas threat index: ${
      latestReport.gasThreatIndex || 20
    } out of 100. ${latestReport.summary}. Probable source: ${
      latestReport.suspectedSource || 'Distributed'
    }. Key emergency action: ${latestReport.precautions[0] || 'Maintain room ventilation.'}`;

    const utterance = new SpeechSynthesisUtterance(speechText);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.onend = () => setIsPlayingAudio(false);
    utterance.onerror = () => setIsPlayingAudio(false);

    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    setIsPlayingAudio(true);
  };

  const handleCopyReport = () => {
    if (!latestReport) return;
    const content = `=====================================================
AERIS INDUSTRIAL GAS SAFETY INCIDENT REPORT
Generated: ${latestReport.timestamp} | Model: ${latestReport.model}
=====================================================
THREAT LEVEL: ${latestReport.riskLevel} (GTI: ${latestReport.gasThreatIndex || 0}/100)
TREND: ${latestReport.trend.toUpperCase()}
PROBABLE SOURCE: ${latestReport.suspectedSource || 'N/A'} (Confidence: ${latestReport.sourceConfidence || 0}%)
GAS CLASSIFICATION: ${latestReport.leakClassification || 'Combustible Hydrocarbon'}
DIFFUSION VECTOR: ${latestReport.dispersionVector || 'Static'}

EXECUTIVE SUMMARY:
${latestReport.summary}

ZONE TELEMETRY BREAKDOWN:
${latestReport.locations.map((l) => `- ${l.location}: ${l.adc} ADC (${l.risk}) - ${l.observation}`).join('\n')}

EMERGENCY SOP PROTOCOL:
${latestReport.sopChecklist?.map((s, i) => `${i + 1}. [${s.priority}] ${s.task} - ${s.detail}`).join('\n') || latestReport.precautions.map((p, i) => `${i + 1}. ${p}`).join('\n')}

DIAGNOSTIC NARRATIVE:
${latestReport.explanation}
=====================================================`;

    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrintDossier = () => {
    window.print();
  };

  const s1 = sensors.find((s) => s.id === 's1') || sensors[0];
  const s2 = sensors.find((s) => s.id === 's2') || sensors[1];
  const s1Adc = s1?.adc || 0;
  const s2Adc = s2?.adc || 0;
  const peakAdc = Math.max(s1Adc, s2Adc);

  const scenarioChips = [
    { label: '🔥 Butane Lighter Test', note: 'Controlled burst from butane cigarette lighter near sensor head' },
    { label: '🍳 Cooking Smoke & Heat', note: 'High temperature frying and cooking steam in kitchen' },
    { label: '⚠️ Rotten Egg Smell', note: 'Noticeable sulfur/mercaptan odor detected near stove valve' },
    { label: '🧹 Alcohol / Aerosol Clean', note: 'Cleaning surface with isopropyl alcohol spray' },
  ];

  const gti = latestReport?.gasThreatIndex ?? Math.min(100, Math.round((peakAdc / threshold) * 85));

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Top Header / Intelligence Command Bar */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#EAE4D9]/80 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div className="flex items-start space-x-4">
          <div className="w-14 h-14 rounded-3xl bg-linear-to-br from-[#9E4A3B] to-[#C16252] flex items-center justify-center text-white shadow-md shadow-[#9E4A3B]/20 shrink-0">
            <Bot className="w-8 h-8" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-2xl font-black text-[#1A1D20] tracking-tight">
                AERIS AI Gas Safety Intelligence
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#EDE7DF] text-[#7A362B]">
                Ollama {selectedModel}
              </span>
            </div>
            <p className="text-sm text-aeris-textSecondary mt-1 max-w-2xl leading-relaxed">
              {s2
                ? 'Synthesizes dual-zone MQ-2 telemetry, calculates gas diffusion vectors, classifies chemical signatures, and formulates emergency countermeasures using local Ollama.'
                : 'Synthesizes live MQ-2 telemetry (GPIO 34) & exhaust fan interlock (GPIO 25), classifies chemical signatures, and formulates emergency countermeasures using local Ollama.'}
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => onRunAnalysis(selectedModel, customNote, ventilation)}
            disabled={isAnalyzing}
            className={`px-6 py-3.5 rounded-2xl font-black text-sm flex items-center space-x-2 transition-all shadow-sm cursor-pointer ${
              isAnalyzing
                ? 'bg-aeris-cardBg text-aeris-textMuted cursor-not-allowed'
                : 'bg-[#9E4A3B] text-white hover:bg-[#853C2E] active:scale-98 shadow-[#9E4A3B]/20'
            }`}
          >
            {isAnalyzing ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Synthesizing Safety Report...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Run AI Diagnosis</span>
              </>
            )}
          </button>

          {onTriggerSpike && (
            <button
              onClick={onTriggerSpike}
              className="px-4 py-3.5 rounded-2xl font-bold text-xs bg-[#FAF7F2] text-[#9E4A3B] border border-[#EAE4D9] hover:bg-[#F4ECE3] transition-all cursor-pointer"
              title="Inject a high gas concentration spike to test emergency response"
            >
              Simulate Spike
            </button>
          )}
        </div>
      </div>

      {/* Scenario & Context Injector Card */}
      <div className="bg-white rounded-3xl p-5 border border-[#EAE4D9]/80 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-aeris-textMuted flex items-center space-x-1.5">
            <Wind className="w-3.5 h-3.5 text-[#9E4A3B]" />
            <span>Environmental Incident Context & Ventilation Status</span>
          </span>
          <div className="flex items-center space-x-2 text-xs">
            <span className="text-aeris-textMuted">Ventilation:</span>
            <select
              value={ventilation}
              onChange={(e) => setVentilation(e.target.value)}
              className="bg-[#FAF7F2] border border-[#EAE4D9] rounded-xl px-2.5 py-1 font-semibold text-[#1A1D20] text-xs outline-hidden"
            >
              <option value="Normal interior ventilation">Normal interior ventilation</option>
              <option value="Poor ventilation (Doors & windows sealed)">Poor ventilation (Sealed room)</option>
              <option value="Active cross-ventilation (Windows open)">Active cross-ventilation (Windows open)</option>
              <option value="Exhaust fan operating in kitchen">Exhaust fan active</option>
            </select>
          </div>
        </div>

        {/* Quick Scenario Chips */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {scenarioChips.map((chip, idx) => (
            <button
              key={idx}
              onClick={() => setCustomNote(chip.note)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                customNote === chip.note
                  ? 'bg-[#9E4A3B] text-white border-[#9E4A3B]'
                  : 'bg-[#FAF7F2] hover:bg-[#F2ECE4] text-[#4A4F54] border-[#EAE4D9]'
              }`}
            >
              {chip.label}
            </button>
          ))}
          {customNote && (
            <button
              onClick={() => setCustomNote('')}
              className="text-[11px] font-bold text-[#9E4A3B] underline ml-1 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {/* Custom Note Input */}
        <div className="pt-1">
          <input
            type="text"
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            placeholder="Type custom operator observations (e.g., 'Noticed whistling sound near LPG regulator', 'Testing new cylinder')..."
            className="w-full text-xs bg-[#FAF7F2] border border-[#EAE4D9] rounded-2xl px-4 py-2.5 text-[#1A1D20] placeholder-[#8C939A] focus:outline-hidden focus:border-[#9E4A3B]"
          />
        </div>
      </div>

      {/* Ollama Daemon & Live Telemetry Strip */}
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
                  {ollamaStatus.online ? 'Online (Port 11434)' : 'Offline'}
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
                  title="Configure local Ollama URL"
                />
              </div>
              <div className="flex justify-between">
                <span>Latency:</span>
                <span className="font-bold text-[#1A1D20]">{ollamaStatus.latencyMs} ms</span>
              </div>
              <div className="flex justify-between">
                <span>History Context:</span>
                <span className="font-bold text-[#1A1D20]">{history.length} samples</span>
              </div>
              <div className="flex justify-between items-center pt-1">
                <span>Model:</span>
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
              <span>Auto-refresh every 15s</span>
            </label>
            {autoAnalyze && (
              <span className="text-[10px] font-black text-[#9E4A3B] animate-pulse">
                Active
              </span>
            )}
          </div>
        </div>

        {/* Location 1 (Primary Node) Snapshot */}
        <div className="bg-white rounded-3xl p-5 border border-[#EAE4D9]/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center space-x-1.5">
                <MapPin className="w-4 h-4 text-[#9E4A3B]" />
                <span className="text-xs font-bold text-[#1A1D20]">
                  {s1?.name || 'MQ-2 Gas Sensor (GPIO 34)'}
                </span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                  s1Adc >= threshold
                    ? 'bg-[#FBE4E0] text-[#9E4A3B]'
                    : s1Adc >= threshold - 400
                    ? 'bg-[#FFF2D6] text-[#D97706]'
                    : 'bg-[#EAE4D9] text-[#2E5A44]'
                }`}
              >
                {s1Adc >= threshold ? 'Alarm' : s1Adc >= threshold - 400 ? 'Elevated' : 'Safe'}
              </span>
            </div>
            <div className="text-2xl font-black text-[#1A1D20] tracking-tight">
              {s1Adc.toLocaleString()} <span className="text-xs font-normal text-aeris-textMuted">ADC</span>
            </div>
            <p className="text-xs text-[#71787E] mt-1">
              Voltage: {(((s1Adc / 4095) * 3.3).toFixed(2))} V (GPIO {s1?.pin || 34})
            </p>
          </div>
          <div className="pt-2 border-t border-[#F2ECE4] flex justify-between items-center text-[11px]">
            <span className="text-aeris-textMuted">Clean Baseline: ~{s1?.baseline || 650} ADC</span>
            <span className="font-bold text-[#1A1D20]">Trip: {threshold} ADC</span>
          </div>
        </div>

        {/* Location 2 (if present) OR Hardware Alarm Guard */}
        {s2 ? (
          <div className="bg-white rounded-3xl p-5 border border-[#EAE4D9]/80 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center space-x-1.5">
                  <MapPin className="w-4 h-4 text-[#D97706]" />
                  <span className="text-xs font-bold text-[#1A1D20]">
                    {s2.name || 'Sensor 2'}
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                    s2Adc >= threshold
                      ? 'bg-[#FBE4E0] text-[#9E4A3B]'
                      : s2Adc >= threshold - 400
                      ? 'bg-[#FFF2D6] text-[#D97706]'
                      : 'bg-[#EAE4D9] text-[#2E5A44]'
                  }`}
                >
                  {s2Adc >= threshold ? 'Alarm' : s2Adc >= threshold - 400 ? 'Elevated' : 'Safe'}
                </span>
              </div>
              <div className="text-2xl font-black text-[#1A1D20] tracking-tight">
                {s2Adc.toLocaleString()} <span className="text-xs font-normal text-aeris-textMuted">ADC</span>
              </div>
              <p className="text-xs text-[#71787E] mt-1">
                Voltage: {(((s2Adc / 4095) * 3.3).toFixed(2))} V (GPIO {s2.pin || 35})
              </p>
            </div>
            <div className="pt-2 border-t border-[#F2ECE4] flex justify-between items-center text-[11px]">
              <span className="text-aeris-textMuted">Clean Baseline: ~{s2.baseline || 1060} ADC</span>
              <span className="font-bold text-[#1A1D20]">Trip: {threshold} ADC</span>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-3xl p-5 border border-[#EAE4D9]/80 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center space-x-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#2E5A44]" />
                  <span className="text-xs font-bold text-[#1A1D20]">
                    Hardware & Alarm Guard
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-[#EAE4D9] text-[#2E5A44]">
                  Active
                </span>
              </div>
              <div className="text-xl font-black text-[#1A1D20] tracking-tight">
                GPIO 26 Siren Active
              </div>
              <p className="text-xs text-[#71787E] mt-1">
                Gas Surge: +{s1?.deltaAdc ?? Math.max(0, s1Adc - (s1?.baseline || 650))} ADC (Alarm at +600)
              </p>
            </div>
            <div className="pt-2 border-t border-[#F2ECE4] flex justify-between items-center text-[11px]">
              <span className="text-aeris-textMuted">Auto-Tare Calibration</span>
              <span className="font-bold text-[#2E5A44]">Active & Calibrated</span>
            </div>
          </div>
        )}
      </div>

      {/* Main AI Report Container */}
      {latestReport ? (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#EAE4D9]/80 shadow-xs space-y-7">
          {/* Top Bar: Threat Level, Gas Threat Index, Audio & Print Buttons */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 pb-6 border-b border-[#F2ECE4]">
            <div className="flex items-center space-x-4">
              <div
                className={`w-16 h-16 rounded-3xl flex items-center justify-center font-black shadow-sm ${
                  latestReport.riskLevel === 'CRITICAL'
                    ? 'bg-[#9E4A3B] text-white animate-pulse'
                    : latestReport.riskLevel === 'HAZARDOUS'
                    ? 'bg-[#D97706] text-white'
                    : latestReport.riskLevel === 'ELEVATED'
                    ? 'bg-[#F59E0B]/20 text-[#D97706]'
                    : 'bg-[#2E5A44]/15 text-[#2E5A44]'
                }`}
              >
                {latestReport.riskLevel === 'CRITICAL' ? (
                  <Flame className="w-8 h-8" />
                ) : latestReport.riskLevel === 'HAZARDOUS' || latestReport.riskLevel === 'ELEVATED' ? (
                  <AlertTriangle className="w-8 h-8" />
                ) : (
                  <ShieldCheck className="w-8 h-8" />
                )}
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2">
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
                    Threat Level: {latestReport.riskLevel}
                  </span>
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#FAF7F2] text-[#4A4F54] border border-[#EAE4D9]">
                    Trend: {latestReport.trend.toUpperCase()}
                  </span>
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#FAF7F2] text-[#7A362B] border border-[#EAE4D9]">
                    {latestReport.leakClassification || 'Hydrocarbon Gas'}
                  </span>
                </div>
                <div className="text-xs text-aeris-textMuted mt-1.5 flex flex-wrap items-center gap-2">
                  <Clock className="w-3.5 h-3.5 inline" />
                  <span>Report #{latestReport.id.slice(-6)} • {latestReport.timestamp}</span>
                  <span>•</span>
                  <span>Engine: {latestReport.model}</span>
                </div>
              </div>
            </div>

            {/* Top Action Utility Buttons */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={handleToggleAudio}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center space-x-1.5 transition-all cursor-pointer ${
                  isPlayingAudio
                    ? 'bg-[#9E4A3B] text-white border-[#9E4A3B] animate-pulse'
                    : 'bg-[#FAF7F2] hover:bg-[#F2ECE4] text-[#1A1D20] border-[#EAE4D9]'
                }`}
                title="Listen to synthesized voice emergency briefing"
              >
                {isPlayingAudio ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>{isPlayingAudio ? 'Stop Audio' : 'Audio Briefing'}</span>
              </button>

              <button
                onClick={handlePrintDossier}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#FAF7F2] hover:bg-[#F2ECE4] text-[#1A1D20] border border-[#EAE4D9] flex items-center space-x-1.5 transition-all cursor-pointer"
                title="Print official safety compliance incident dossier"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Dossier</span>
              </button>

              <button
                onClick={handleCopyReport}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#FAF7F2] hover:bg-[#F2ECE4] text-[#1A1D20] border border-[#EAE4D9] flex items-center space-x-1.5 transition-all cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-600">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Text</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Gas Threat Index & Source Diffusion Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Gas Threat Index Radial Gauge */}
            <div className="bg-[#FAF7F2] p-6 rounded-3xl border border-[#EAE4D9] flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-aeris-textMuted flex items-center space-x-1.5">
                  <Activity className="w-4 h-4 text-[#9E4A3B]" />
                  <span>Gas Threat Index (GTI)</span>
                </span>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-white border border-[#EAE4D9] text-[#1A1D20]">
                  0 - 100 Scale
                </span>
              </div>

              <div className="my-4 flex items-center justify-center">
                <div className="relative w-36 h-36 flex items-center justify-center">
                  <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                    <circle
                      cx="50"
                      cy="50"
                      r="40"
                      stroke="#EAE4D9"
                      strokeWidth="10"
                      fill="transparent"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r="40"
                      stroke={gti >= 75 ? '#9E4A3B' : gti >= 50 ? '#D97706' : gti >= 25 ? '#F59E0B' : '#2E5A44'}
                      strokeWidth="10"
                      strokeDasharray={2 * Math.PI * 40}
                      strokeDashoffset={2 * Math.PI * 40 * (1 - gti / 100)}
                      strokeLinecap="round"
                      fill="transparent"
                      className="transition-all duration-1000 ease-out"
                    />
                  </svg>
                  <div className="absolute flex flex-col items-center justify-center">
                    <span className="text-3xl font-black text-[#1A1D20]">{gti}</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-aeris-textMuted">
                      {gti >= 75 ? 'Critical' : gti >= 50 ? 'Hazardous' : gti >= 25 ? 'Moderate' : 'Safe'}
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-[#5A6065] text-center leading-relaxed">
                {s2
                  ? 'Calculated from dual-sensor baseline delta, rate of climb, and calibrated trip margin.'
                  : 'Calculated from MQ-2 baseline surge, rate of climb, and calibrated alarm trip margin.'}
              </p>
            </div>

            {/* Source Localization & Diffusion Direction */}
            <div className="lg:col-span-2 bg-[#FAF7F2] p-6 rounded-3xl border border-[#EAE4D9] flex flex-col justify-between space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-aeris-textMuted flex items-center space-x-1.5">
                  <Compass className="w-4 h-4 text-[#9E4A3B]" />
                  <span>{s2 ? 'Source Localization & Atmospheric Diffusion' : 'Active Node Concentration & Ventilation Status'}</span>
                </span>
                <span className="text-xs font-black text-[#9E4A3B] bg-[#FBE4E0] px-2.5 py-0.5 rounded-full">
                  {latestReport.sourceConfidence || 95}% {s2 ? 'Origin Confidence' : 'Signal Confidence'}
                </span>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[#1A1D20]">
                    {s2 ? 'Probable Origin:' : 'Monitored Node:'}{' '}
                    <span className="text-[#9E4A3B]">{latestReport.suspectedSource || (s1?.name || 'MQ-2 Gas Sensor')}</span>
                  </span>
                  <span className="text-xs font-semibold text-aeris-textMuted">
                    {s2
                      ? `Delta: ${Math.abs(s1Adc - s2Adc)} ADC Counts`
                      : `Surge: +${Math.max(0, s1Adc - (s1?.baseline ?? 650))} ADC Counts`}
                  </span>
                </div>

                {/* Level Bar(s) */}
                <div className="space-y-2">
                  <div>
                    <div className="flex justify-between text-xs font-bold text-[#1A1D20] mb-1">
                      <span>{s1?.name || 'Primary Gas Node (GPIO 34)'}</span>
                      <span>{s1Adc} / {threshold} ADC</span>
                    </div>
                    <div className="w-full bg-[#EAE4D9] rounded-full h-3 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-700 ${
                          s1Adc >= threshold ? 'bg-[#9E4A3B]' : s1Adc >= threshold - 400 ? 'bg-[#D97706]' : 'bg-[#2E5A44]'
                        }`}
                        style={{ width: `${Math.min(100, (s1Adc / threshold) * 100)}%` }}
                      />
                    </div>
                  </div>

                  {s2 && (
                    <div>
                      <div className="flex justify-between text-xs font-bold text-[#1A1D20] mb-1">
                        <span>{s2.name || 'Secondary Node (GPIO 35)'}</span>
                        <span>{s2Adc} / {threshold} ADC</span>
                      </div>
                      <div className="w-full bg-[#EAE4D9] rounded-full h-3 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-700 ${
                            s2Adc >= threshold ? 'bg-[#9E4A3B]' : s2Adc >= threshold - 400 ? 'bg-[#D97706]' : 'bg-[#2E5A44]'
                          }`}
                          style={{ width: `${Math.min(100, (s2Adc / threshold) * 100)}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Diffusion Vector Chip */}
                <div className="p-3 bg-white rounded-2xl border border-[#EAE4D9] text-xs font-medium text-[#4A4F54] flex items-start space-x-2">
                  <Wind className="w-4 h-4 text-[#9E4A3B] shrink-0 mt-0.5" />
                  <span>{latestReport.dispersionVector || 'Atmospheric concentration is uniform.'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Executive Summary Narrative */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-aeris-textMuted mb-2">
              Executive AI Diagnostic Assessment
            </h4>
            <div className="bg-[#FAF7F2] p-5 rounded-2xl border border-[#EAE4D9] text-sm text-[#1A1D20] font-medium leading-relaxed">
              {latestReport.summary}
            </div>
          </div>

          {/* Interactive Step-by-Step Emergency SOP Checklist */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-aeris-textMuted flex items-center space-x-1.5">
                <Zap className="w-4 h-4 text-[#9E4A3B]" />
                <span>Standard Operating Procedures (SOP) Action Checklist</span>
              </h4>
              <span className="text-xs font-bold text-[#1A1D20] bg-[#FAF7F2] border border-[#EAE4D9] px-2.5 py-1 rounded-xl">
                {completedSopIds.size} / {(latestReport.sopChecklist?.length || latestReport.precautions.length)} Completed
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {(latestReport.sopChecklist && latestReport.sopChecklist.length > 0
                ? latestReport.sopChecklist
                : latestReport.precautions.map((p, i) => ({
                    id: `sop-${i + 1}`,
                    task: p,
                    priority: (i <= 1 ? 'CRITICAL' : 'HIGH') as 'CRITICAL' | 'HIGH',
                    detail: `Safety step #${i + 1}`,
                    completed: false,
                  }))
              ).map((item) => {
                const isChecked = completedSopIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    onClick={() => toggleSopItem(item.id)}
                    className={`flex items-start justify-between p-4 rounded-2xl border cursor-pointer transition-all ${
                      isChecked
                        ? 'bg-[#EFF5F1] border-[#DFECE3]'
                        : 'bg-[#FAF7F2] border-[#EAE4D9] hover:bg-[#F4ECE3]'
                    }`}
                  >
                    <div className="flex items-start space-x-3">
                      <div
                        className={`w-5 h-5 rounded-lg border mt-0.5 flex items-center justify-center shrink-0 transition-all ${
                          isChecked ? 'bg-[#2E5A44] border-[#2E5A44] text-white' : 'border-[#C4BCB1] bg-white'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>
                      <div>
                        <span
                          className={`text-xs font-bold block ${
                            isChecked ? 'line-through text-[#7D8489]' : 'text-[#1A1D20]'
                          }`}
                        >
                          {item.task}
                        </span>
                        <span className="text-[11px] text-aeris-textMuted">{item.detail}</span>
                      </div>
                    </div>

                    <span
                      className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ml-2 ${
                        item.priority === 'CRITICAL'
                          ? 'bg-[#9E4A3B] text-white'
                          : item.priority === 'HIGH'
                          ? 'bg-[#D97706] text-white'
                          : 'bg-[#2E5A44]/15 text-[#2E5A44]'
                      }`}
                    >
                      {item.priority}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Full Scientific & Technical Diagnostic Rationale */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-aeris-textMuted mb-2 flex items-center space-x-1.5">
              <FileText className="w-4 h-4 text-[#9E4A3B]" />
              <span>Diagnostic Narrative & Chemical Sensor Rationale</span>
            </h4>
            <div className="p-5 rounded-2xl bg-[#FAF7F2] border border-[#EAE4D9] font-mono text-xs text-[#2A2E33] leading-relaxed whitespace-pre-wrap max-h-96 overflow-y-auto">
              {latestReport.explanation}
            </div>
          </div>
        </div>
      ) : (
        /* Empty State */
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
            onClick={() => onRunAnalysis(selectedModel, customNote, ventilation)}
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
            Session Report Archive ({reportHistory.length})
          </h3>
          <div className="space-y-3">
            {reportHistory.map((rep) => (
              <div
                key={rep.id}
                className="p-4 rounded-2xl border border-[#EAE4D9] bg-[#FAF7F2] flex items-center justify-between text-xs"
              >
                <div className="flex items-center space-x-3">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                      rep.riskLevel === 'CRITICAL'
                        ? 'bg-[#9E4A3B] text-white'
                        : rep.riskLevel === 'HAZARDOUS'
                        ? 'bg-[#D97706] text-white'
                        : rep.riskLevel === 'ELEVATED'
                        ? 'bg-[#FDF0D1] text-[#D97706]'
                        : 'bg-[#2E5A44]/10 text-[#2E5A44]'
                    }`}
                  >
                    {rep.riskLevel}
                  </span>
                  <span className="font-bold text-[#1A1D20]">
                    {rep.summary.slice(0, 75)}...
                  </span>
                </div>
                <div className="text-aeris-textMuted flex items-center space-x-2">
                  <span>{rep.timestamp}</span>
                  <span className="font-mono text-[10px] bg-black/5 px-1.5 py-0.5 rounded">
                    GTI: {rep.gasThreatIndex || 0}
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

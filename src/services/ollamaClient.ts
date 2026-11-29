import {
  OllamaReport,
  OllamaLocationAssessment,
  SensorNode,
  ReadingHistoryPoint,
  OllamaSOPItem,
} from '../types';

export interface OllamaHealthStatus {
  online: boolean;
  activeEndpoint: string;
  latencyMs: number;
  models: string[];
  error?: string;
}

export interface OllamaGenerateRequest {
  endpoint?: string;
  model?: string;
  sensors: SensorNode[];
  history: ReadingHistoryPoint[];
  threshold: number;
  customPromptNote?: string;
  ventilationStatus?: string;
}

class OllamaService {
  private defaultBaseUrl: string = 'http://localhost:11434';
  private proxyBaseUrl: string = '/ollama-proxy';
  private defaultModel: string = 'qwen2.5:7b';
  private activeWorkingUrl: string | null = null;

  /**
   * Determine the most responsive reachable endpoint (direct or Vite proxy)
   */
  public async getEffectiveBaseUrl(candidateUrl?: string): Promise<string> {
    const urlsToTry: string[] = [];

    if (candidateUrl && candidateUrl.trim()) {
      urlsToTry.push(candidateUrl.replace(/\/+$/, ''));
    }
    if (this.activeWorkingUrl) {
      urlsToTry.push(this.activeWorkingUrl);
    }
    urlsToTry.push(this.defaultBaseUrl);
    urlsToTry.push(this.proxyBaseUrl);

    for (const url of Array.from(new Set(urlsToTry))) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);
        const res = await fetch(`${url}/api/tags`, {
          method: 'GET',
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (res.ok) {
          this.activeWorkingUrl = url;
          return url;
        }
      } catch {
        // try next candidate
      }
    }

    return candidateUrl || this.defaultBaseUrl;
  }

  /**
   * Ping Ollama and fetch list of installed models
   */
  public async checkHealth(baseUrl?: string): Promise<OllamaHealthStatus> {
    const start = performance.now();
    const effectiveUrl = await this.getEffectiveBaseUrl(baseUrl);

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);

      const res = await fetch(`${effectiveUrl}/api/tags`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const latencyMs = Math.round(performance.now() - start);

      if (res.ok) {
        const data = await res.json();
        const models: string[] = Array.isArray(data.models)
          ? data.models.map((m: any) => m.name || m.model || String(m))
          : [];

        return {
          online: true,
          activeEndpoint: effectiveUrl,
          latencyMs,
          models,
        };
      }

      return {
        online: false,
        activeEndpoint: effectiveUrl,
        latencyMs,
        models: [],
        error: `HTTP ${res.status}: ${res.statusText}`,
      };
    } catch (err: any) {
      const latencyMs = Math.round(performance.now() - start);
      return {
        online: false,
        activeEndpoint: effectiveUrl,
        latencyMs,
        models: [],
        error: err.name === 'AbortError' ? 'Connection timed out' : err.message || 'Cannot connect to Ollama',
      };
    }
  }

  /**
   * Generate an in-depth AI gas safety and trend analysis report
   */
  public async generateReport(request: OllamaGenerateRequest): Promise<OllamaReport> {
    const model = request.model || this.defaultModel;
    const effectiveUrl = await this.getEffectiveBaseUrl(request.endpoint);

    const isSingleSensor = request.sensors.length <= 1;
    const s1 = request.sensors.find((s) => s.id === 's1') || request.sensors[0];
    const s2 = isSingleSensor ? undefined : (request.sensors.find((s) => s.id === 's2') || request.sensors[1]);

    // Compute telemetry rate of change and differential metrics
    const recentHistory = request.history.slice(-15).map((h) => ({
      time: h.timeLabel,
      s1_adc: h.adc,
      ...(!isSingleSensor && h.adc2 !== undefined ? { s2_adc: h.adc2 } : {}),
      threshold: h.threshold,
    }));

    const s1Adc = s1?.adc || 0;
    const s2Adc = s2?.adc || 0;
    const peakAdc = isSingleSensor ? s1Adc : Math.max(s1Adc, s2Adc);
    const adcDelta = isSingleSensor ? Math.max(0, s1Adc - (s1?.baseline ?? 650)) : Math.abs(s1Adc - s2Adc);

    // Calculate gas threat index (0 - 100)
    const baseGTI = Math.min(100, Math.max(0, Math.round(((peakAdc - 650) / Math.max(100, request.threshold - 650)) * 75)));
    const calculatedGTI = peakAdc >= request.threshold ? Math.min(100, 85 + Math.round(((peakAdc - request.threshold) / 1000) * 15)) : baseGTI;

    // Determine probable source
    const suspectedSource = isSingleSensor
      ? `${s1?.name || 'MQ-2 Gas Sensor'} (${s1?.location || 'Primary Zone · GPIO 34'})`
      : s1Adc > s2Adc + 120
      ? `${s1?.name || 'Sensor 1'} (${s1?.location || 'Kitchen Area'})`
      : s2Adc > s1Adc + 120
      ? `${s2?.name || 'Sensor 2'} (${s2?.location || 'Living Room'})`
      : 'Uniform Ambient Dispersion (Both zones equal)';

    const sourceConfidence = isSingleSensor ? 95 : adcDelta > 300 ? 92 : adcDelta > 150 ? 82 : 65;

    // Gas classification heuristic
    let leakClassification: OllamaReport['leakClassification'] = 'Clean Air Baseline';
    if (peakAdc >= request.threshold) {
      leakClassification = 'LPG / Propane / Combustible';
    } else if (peakAdc >= request.threshold - 500) {
      leakClassification = 'Smoke / Combustion Particle';
    } else if (peakAdc > 1100) {
      leakClassification = 'Alcohol / Volatile VOC';
    }

    const prompt = `You are AERIS-AI, a Senior Industrial Chemical Safety Engineer and Hazardous Gas Response Specialist.
Analyze the following real-time telemetry from an ${isSingleSensor ? 'ESP32 single-sensor MQ-2 gas detection & automated 5V exhaust fan interlock system' : 'ESP32 dual MQ-2 gas sensor network'}:

DEPLOYMENT CONTEXT:
- Sensor Supply: 5V VIN (Clean Air Baseline: ~${s1?.baseline ?? 650} ADC)
- Warning Alarm & Exhaust Fan Relay (GPIO 25) Trip Threshold: ${request.threshold} ADC
- Room Ventilation Status: ${request.ventilationStatus || 'Normal interior ventilation'}
${request.customPromptNote ? `- Operator Incident Note: "${request.customPromptNote}"` : ''}

ZONE TELEMETRY:
1. PRIMARY NODE (GPIO ${s1?.pin || 34}) - ${s1?.location || 'Primary Monitoring Zone'}:
   - Reading: ${s1Adc} ADC | Sensor Voltage: ${s1?.sensorVoltage ? s1.sensorVoltage.toFixed(2) + 'V' : (((s1Adc / 4095) * 3.3).toFixed(2)) + 'V'}
   - Status: ${s1?.alarm ? 'TRIPPED ALARM (Buzzer GPIO 26 + Exhaust Fan GPIO 25 ACTIVE)' : s1Adc >= request.threshold - 300 ? 'ELEVATED' : 'SAFE'}
${s2 ? `
2. SECONDARY NODE (GPIO ${s2?.pin || 35}) - ${s2?.location || 'Living Room / Cylinder Storage'}:
   - Reading: ${s2Adc} ADC | Pin Voltage: ${s2?.sensorVoltage ? s2.sensorVoltage.toFixed(2) + 'V' : (((s2Adc / 4095) * 3.3).toFixed(2)) + 'V'}
   - Status: ${s2?.alarm ? 'TRIPPED ALARM' : s2Adc >= request.threshold - 300 ? 'ELEVATED' : 'SAFE'}
` : ''}
CALCULATED METRICS:
- Peak Concentration: ${peakAdc} ADC
- ${isSingleSensor ? `Surge Above Baseline: +${adcDelta} ADC` : `Zone Difference (Delta): ${adcDelta} ADC`}
- Estimated Gas Threat Index: ${calculatedGTI}/100
- Recent 10 Telemetry Samples: ${JSON.stringify(recentHistory.slice(-10))}

INSTRUCTIONS:
Generate a thorough, authoritative, and structured gas hazard safety report with the following exact headers:
[EXECUTIVE_SUMMARY] (2-3 concise sentences summarizing atmospheric condition, leak presence, and immediate danger)
[GAS_CLASSIFICATION] (Probable gas family: LPG/Propane, Natural Gas/Methane, Smoke/Combustion, or Solvents/Alcohol)
[ZONE_DIFFUSION_ANALYSIS] (Explain which room has higher accumulation, rate of diffusion across zones, and airflow impact)
[EMERGENCY_SOP_CHECKLIST] (5 numbered, chronological, highly actionable safety steps - e.g. evacuation, cylinder valve shutoff, window cross-ventilation, electrical isolation, emergency contact)
[TECHNICAL_REASONING] (Detailed technical explanation of the MQ-2 sensor tin dioxide SnO2 behavior, ADC levels, voltage correlation, and recommendations)

Write in a crisp, professional, safety-first tone.`;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 75000);

      const response = await fetch(`${effectiveUrl}/api/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model,
          prompt,
          stream: false,
          options: {
            temperature: 0.25,
            top_p: 0.85,
          },
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`Ollama API error: HTTP ${response.status} ${response.statusText}`);
      }

      const result = await response.json();
      const rawText: string = result.response || '';

      return this.parseOllamaResponse(
        rawText,
        model,
        request.sensors,
        request.threshold,
        calculatedGTI,
        suspectedSource,
        sourceConfidence,
        leakClassification,
        request.customPromptNote
      );
    } catch (err: any) {
      console.warn('Ollama generate failed, using intelligent telemetry fallback:', err);
      return this.buildTelemetryFallbackReport(
        err.message,
        model,
        request.sensors,
        request.history,
        request.threshold,
        request.customPromptNote
      );
    }
  }

  /**
   * Parse Ollama LLM text output into structured report fields
   */
  private parseOllamaResponse(
    text: string,
    model: string,
    sensors: SensorNode[],
    threshold: number,
    calculatedGTI: number,
    suspectedSource: string,
    sourceConfidence: number,
    leakClassification: OllamaReport['leakClassification'],
    customNote?: string
  ): OllamaReport {
    const s1 = sensors.find((s) => s.id === 's1') || sensors[0];
    const s2 = sensors.find((s) => s.id === 's2') || sensors[1];
    const s1Adc = s1?.adc || 0;
    const s2Adc = s2?.adc || 0;
    const peakAdc = Math.max(s1Adc, s2Adc);

    // Trend
    let trend: OllamaReport['trend'] = 'stable';
    if (/increas|rising|spike|climb/i.test(text)) trend = 'increasing';
    else if (/decreas|falling|clearing|dropping/i.test(text)) trend = 'decreasing';
    else if (/fluctuat|jitter|unstable/i.test(text)) trend = 'fluctuating';

    // Risk Level
    let riskLevel: OllamaReport['riskLevel'] = 'SAFE';
    if (calculatedGTI >= 80 || peakAdc >= threshold) {
      riskLevel = 'CRITICAL';
    } else if (calculatedGTI >= 60 || peakAdc >= threshold - 300) {
      riskLevel = 'HAZARDOUS';
    } else if (calculatedGTI >= 35 || peakAdc >= threshold - 600) {
      riskLevel = 'ELEVATED';
    }

    // Extract Summary
    const summaryMatch = text.match(/\[EXECUTIVE_SUMMARY\][:\s*-]+([\s\S]*?)(?=\n\[|$)/i) ||
      text.match(/SUMMARY[:\s*-]+([^\n]+(?:\n[^\n]+)?)/i);
    const summary = summaryMatch
      ? summaryMatch[1].replace(/\[\/?EXECUTIVE_SUMMARY\]/g, '').trim()
      : text.split('\n\n')[0].replace(/^#+\s*/, '').trim().slice(0, 260);

    // Extract SOP Checklist
    const sopChecklist: OllamaSOPItem[] = [];
    const sopMatch = text.match(/\[EMERGENCY_SOP_CHECKLIST\][:\s*-]+([\s\S]*?)(?=\n\[|$)/i) ||
      text.match(/(?:PRECAUTIONS|RECOMMENDATIONS|SAFETY STEPS)[:\s*-]+([\s\S]*?)(?:\n\n[A-Z]|$)/i);

    if (sopMatch) {
      const lines = sopMatch[1].split('\n');
      let itemIdx = 1;
      for (const line of lines) {
        const cleaned = line.replace(/^[\s*\-•\d.]+\s*/, '').replace(/\[.*?\]/g, '').trim();
        if (cleaned.length > 8 && cleaned.length < 200) {
          sopChecklist.push({
            id: `sop-${itemIdx}`,
            task: cleaned,
            priority: itemIdx <= 2 ? 'CRITICAL' : itemIdx <= 4 ? 'HIGH' : 'MEDIUM',
            detail: `Mandatory safety countermeasure #${itemIdx}`,
            completed: false,
          });
          itemIdx++;
          if (sopChecklist.length >= 5) break;
        }
      }
    }

    if (sopChecklist.length === 0) {
      sopChecklist.push(
        { id: 'sop-1', task: 'Evacuate all personnel and pets from identified danger zones.', priority: 'CRITICAL', detail: 'Primary life safety priority', completed: false },
        { id: 'sop-2', task: 'Manually shut off the main LPG cylinder regulator / gas supply valve.', priority: 'CRITICAL', detail: 'Stop fuel supply at source', completed: false },
        { id: 'sop-3', task: 'Open all exterior doors and windows to create cross-ventilation.', priority: 'HIGH', detail: 'Rapid gas dispersion protocol', completed: false },
        { id: 'sop-4', task: 'DO NOT toggle light switches, operate fans, or create any electrical sparks.', priority: 'HIGH', detail: 'Eliminate ignition sources', completed: false },
        { id: 'sop-5', task: 'Call Fire/Gas Emergency Helpline if gas odor persists after 5 minutes.', priority: 'MEDIUM', detail: 'Professional remediation', completed: false }
      );
    }

    // Extract Diffusion Analysis
    const diffusionMatch = text.match(/\[ZONE_DIFFUSION_ANALYSIS\][:\s*-]+([\s\S]*?)(?=\n\[|$)/i);
    const dispersionVector = diffusionMatch
      ? diffusionMatch[1].trim().slice(0, 180)
      : s1Adc > s2Adc + 150
      ? `Active gas gradient moving from ${s1?.location || 'Kitchen'} towards ${s2?.location || 'Living Room'} (Delta: +${s1Adc - s2Adc} ADC).`
      : s2Adc > s1Adc + 150
      ? `Elevated concentration localized in ${s2?.location || 'Living Room'} (Delta: +${s2Adc - s1Adc} ADC).`
      : 'Atmospheric concentration is uniformly dispersed across both monitored zones.';

    // Precautions string list
    const precautions = sopChecklist.map((s) => s.task);

    // Locations
    const locations: OllamaLocationAssessment[] = [
      {
        location: s1?.location || 'Kitchen / Cooking Area',
        sensorId: 's1',
        adc: s1Adc,
        risk: s1Adc >= threshold ? 'CRITICAL' : s1Adc >= threshold - 400 ? 'ELEVATED' : 'SAFE',
        observation: s1Adc >= threshold
          ? 'CRITICAL LEAK: Gas threshold breached at primary kitchen node.'
          : s1Adc >= threshold - 400
          ? 'Elevated baseline reading observed. Approaching caution threshold.'
          : 'Clean atmospheric levels detected. Baseline normal.',
      },
    ];

    if (s2) {
      locations.push({
        location: s2.location || 'Living Room / Cylinder Storage',
        sensorId: 's2',
        adc: s2Adc,
        risk: s2Adc >= threshold ? 'CRITICAL' : s2Adc >= threshold - 400 ? 'ELEVATED' : 'SAFE',
        observation: s2Adc >= threshold
          ? 'CRITICAL ACCUMULATION: Secondary zone alarm trip point exceeded.'
          : s2Adc >= threshold - 400
          ? 'Elevated readings detected; likely cross-room diffusion from adjacent zone.'
          : 'Clean atmospheric levels detected in secondary zone.',
      });
    }

    return {
      id: `rep-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      model,
      trend,
      riskLevel,
      summary,
      explanation: text,
      locations,
      precautions,
      rawResponse: text,
      isMock: false,
      gasThreatIndex: calculatedGTI,
      suspectedSource,
      sourceConfidence,
      leakClassification,
      dispersionVector,
      sopChecklist,
      customNote,
    };
  }

  /**
   * Diagnostic fallback report if Ollama local server is offline or timed out
   */
  private buildTelemetryFallbackReport(
    reason: string,
    model: string,
    sensors: SensorNode[],
    history: ReadingHistoryPoint[],
    threshold: number,
    customNote?: string
  ): OllamaReport {
    const isSingleSensor = sensors.length <= 1;
    const s1 = sensors.find((s) => s.id === 's1') || sensors[0];
    const s2 = isSingleSensor ? undefined : (sensors.find((s) => s.id === 's2') || sensors[1]);
    const s1Adc = s1?.adc || 0;
    const s2Adc = s2?.adc || 0;
    const peakAdc = isSingleSensor ? s1Adc : Math.max(s1Adc, s2Adc);
    const adcDelta = isSingleSensor ? Math.max(0, s1Adc - (s1?.baseline ?? 650)) : Math.abs(s1Adc - s2Adc);

    const isAlarm = peakAdc >= threshold;
    const isElevated = !isAlarm && peakAdc >= threshold - 400;

    const riskLevel: OllamaReport['riskLevel'] = isAlarm
      ? 'CRITICAL'
      : isElevated
      ? 'ELEVATED'
      : 'SAFE';

    // Calculate GTI
    const calculatedGTI = isAlarm
      ? Math.min(100, 85 + Math.round(((peakAdc - threshold) / 1000) * 15))
      : isElevated
      ? Math.min(75, 45 + Math.round(((peakAdc - (threshold - 400)) / 400) * 30))
      : Math.min(30, Math.round(((peakAdc - 500) / 700) * 30));

    // Calculate Trend
    let trend: OllamaReport['trend'] = 'stable';
    if (history.length >= 4) {
      const recent = history.slice(-4).map((h) => h.adc);
      const delta = recent[recent.length - 1] - recent[0];
      if (delta > 80) trend = 'increasing';
      else if (delta < -80) trend = 'decreasing';
      else trend = 'stable';
    }

    const suspectedSource = isSingleSensor
      ? `${s1?.name || 'MQ-2 Gas Sensor'} (${s1?.location || 'Primary Zone · GPIO 34'})`
      : s1Adc > s2Adc + 100
      ? `${s1?.name || 'Sensor 1'} (${s1?.location || 'Kitchen'})`
      : s2Adc > s1Adc + 100
      ? `${s2?.name || 'Sensor 2'} (${s2?.location || 'Living Room'})`
      : 'Distributed / Uniform Atmosphere';

    const sourceConfidence = isSingleSensor ? 95 : adcDelta > 250 ? 90 : adcDelta > 100 ? 78 : 60;

    const leakClassification: OllamaReport['leakClassification'] = isAlarm
      ? 'LPG / Propane / Combustible'
      : isElevated
      ? 'Smoke / Combustion Particle'
      : 'Clean Air Baseline';

    const dispersionVector = isSingleSensor
      ? isAlarm
        ? `Surge of +${adcDelta} ADC above clean-air baseline detected at GPIO 34. Exhaust fan relay (GPIO 25) actively purging zone.`
        : `Single-node baseline steady at ${s1Adc} ADC (+${adcDelta} ADC surge). Exhaust fan in standby.`
      : s1Adc > s2Adc + 100
      ? `Gas concentration gradient concentrated at ${s1?.location || 'Kitchen'} (Delta: +${s1Adc - s2Adc} ADC). Natural airflow carries residual particles toward secondary zone.`
      : s2Adc > s1Adc + 100
      ? `Gas accumulation localized at ${s2?.location || 'Living Room'} (Delta: +${s2Adc - s1Adc} ADC).`
      : 'Both sensor nodes indicate equal atmospheric concentration.';

    const summary = isAlarm
      ? `CRITICAL GAS LEAK ALERT: Elevated hydrocarbon concentration (${peakAdc} ADC) has breached the safety threshold of ${threshold} ADC at ${suspectedSource}. Exhaust fan (GPIO 25) and alarm buzzer (GPIO 26) activated.`
      : isElevated
      ? `ELEVATED READINGS: Telemetry is elevated (${peakAdc} ADC) above clean-air baseline. Monitor for upward trajectory.`
      : isSingleSensor
      ? `ATMOSPHERIC INTEGRITY NORMAL: MQ-2 sensor (GPIO 34) reports safe clean air (${s1Adc} ADC). Zero combustible threat detected.`
      : `ATMOSPHERIC INTEGRITY NORMAL: Dual MQ-2 nodes report safe clean air baselines (${s1Adc} and ${s2Adc} ADC). Zero combustible threat detected.`;

    const sopChecklist: OllamaSOPItem[] = isAlarm
      ? [
          { id: 'sop-1', task: 'Evacuate all occupants from the building immediately.', priority: 'CRITICAL', detail: 'Do not hesitate or gather belongings', completed: false },
          { id: 'sop-2', task: 'Shut off the main LPG cylinder valve or gas meter supply valve.', priority: 'CRITICAL', detail: 'Turn valve clockwise until sealed', completed: false },
          { id: 'sop-3', task: 'Allow automated 5V exhaust fan (GPIO 25) & open windows to purge gas.', priority: 'HIGH', detail: 'Dissipate combustible accumulation', completed: false },
          { id: 'sop-4', task: 'STRICTLY PROHIBITED: Do not toggle AC wall switches or use open flames.', priority: 'HIGH', detail: 'Prevent electrical spark ignition', completed: false },
          { id: 'sop-5', task: 'Contact the local Gas Emergency Service or Fire Department from outside.', priority: 'MEDIUM', detail: 'Wait for professional clearance', completed: false },
        ]
      : [
          { id: 'sop-1', task: 'Maintain normal room cross-ventilation.', priority: 'MEDIUM', detail: 'Standard air circulation hygiene', completed: false },
          { id: 'sop-2', task: 'Verify MQ-2 heater (5V VIN) baseline calibration via Tare button.', priority: 'MEDIUM', detail: 'Sensor baseline stabilization', completed: false },
          { id: 'sop-3', task: 'Ensure gas stove knobs and LPG regulator clamps are securely tightened.', priority: 'HIGH', detail: 'Preventative inspection routine', completed: false },
          { id: 'sop-4', task: 'Verify 5V exhaust fan relay (GPIO 25) battery charge and Auto mode.', priority: 'HIGH', detail: 'Automated mitigation readiness', completed: false },
        ];

    const locations: OllamaLocationAssessment[] = [
      {
        location: s1?.location || 'Primary Monitoring Zone (GPIO 34)',
        sensorId: 's1',
        adc: s1Adc,
        risk: s1Adc >= threshold ? 'CRITICAL' : s1Adc >= threshold - 400 ? 'ELEVATED' : 'SAFE',
        observation: s1Adc >= threshold
          ? 'Threshold breached. High combustible gas concentration — exhaust fan active.'
          : 'Baseline atmospheric reading within safe range.',
      },
      ...(s2
        ? [
            {
              location: s2.location || 'Living Room / Cylinder Storage',
              sensorId: 's2',
              adc: s2Adc,
              risk: (s2Adc >= threshold ? 'CRITICAL' : s2Adc >= threshold - 400 ? 'ELEVATED' : 'SAFE') as OllamaLocationAssessment['risk'],
              observation: s2Adc >= threshold
                ? 'Threshold breached. Severe gas accumulation in secondary zone.'
                : 'Baseline atmospheric reading within safe range.',
            },
          ]
        : []),
    ];

    const explanation = `### AERIS Industrial Gas Safety Intelligence Report
*Generated via Telemetry Rule Engine (Ollama: ${reason})*

**1. Sensor Telemetry Overview:**
- **${s1?.name || 'MQ-2 Gas Sensor'} (${s1?.location || 'GPIO 34'}):** ${s1Adc} ADC (Voltage: ${(((s1Adc / 4095) * 3.3).toFixed(2))}V)
${s2 ? `- **${s2.name || 'Secondary Node'} (${s2.location || 'Living Room'}):** ${s2Adc} ADC (Voltage: ${(((s2Adc / 4095) * 3.3).toFixed(2))}V)\n` : ''}- **Safety Interlock (GPIO 25 Exhaust Fan + GPIO 26 Buzzer):** ${isAlarm ? 'ACTIVE / PURGING' : 'STANDBY (AUTO)'}

**2. Physical & Chemical Assessment:**
The MQ-2 tin dioxide (SnO2) sensing element reduces resistance in the presence of combustible gases (LPG, propane, methane, butane, smoke).
Current status: **${isAlarm ? 'HAZARDOUS ATMOSPHERIC BREACH' : 'ATMOSPHERE SECURE'}**

**3. Actionable Directives:**
${sopChecklist.map((s, i) => `${i + 1}. [${s.priority}] ${s.task}`).join('\n')}
`;

    return {
      id: `rep-fallback-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      model: `${model} (Safety Fallback Engine)`,
      trend,
      riskLevel,
      summary,
      explanation,
      locations,
      precautions: sopChecklist.map((s) => s.task),
      rawResponse: explanation,
      isMock: true,
      gasThreatIndex: calculatedGTI,
      suspectedSource,
      sourceConfidence,
      leakClassification,
      dispersionVector,
      sopChecklist,
      customNote,
    };
  }
}

export const ollamaService = new OllamaService();

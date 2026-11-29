import { OllamaReport, OllamaLocationAssessment, SensorNode, ReadingHistoryPoint } from '../types';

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
    // Browser might allow direct fetch if Ollama has OLLAMA_ORIGINS="*"
    urlsToTry.push(this.defaultBaseUrl);
    // Vite proxy handles CORS automatically when running in dev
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
        // try next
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

    const s1 = request.sensors.find((s) => s.id === 's1') || request.sensors[0];
    const s2 = request.sensors.find((s) => s.id === 's2') || request.sensors[1];

    // Format historical trend points
    const recentHistory = request.history.slice(-15).map((h) => ({
      time: h.timeLabel,
      s1_adc: h.adc,
      ...(h.adc2 !== undefined ? { s2_adc: h.adc2 } : {}),
      threshold: h.threshold,
    }));

    const prompt = `You are an expert industrial chemical and gas safety assistant analyzing real-time readings from an experimental dual MQ-2 gas sensor array deployed in a multi-room facility.

SENSOR 1 (Primary Location: ${s1?.location || 'Kitchen / Cooking Area'}):
- Pin: GPIO ${s1?.pin || 34}
- Current ADC: ${s1?.adc ?? 'N/A'} (0-4095 scale)
- Estimated Voltage: ${s1?.sensorVoltage ? s1.sensorVoltage + 'V' : (s1?.pinVoltage ? s1.pinVoltage + 'V' : 'N/A')}
- Threshold: ${s1?.threshold || request.threshold}
- Alarm Status: ${s1?.alarm ? 'TRIGGERED (LEAK DETECTED)' : 'Normal'}

SENSOR 2 (Secondary Location: ${s2?.location || 'Living Room / Cylinder Storage'}):
- Pin: GPIO ${s2?.pin || 35}
- Current ADC: ${s2?.adc ?? 'N/A'} (0-4095 scale)
- Estimated Voltage: ${s2?.sensorVoltage ? s2.sensorVoltage + 'V' : (s2?.pinVoltage ? s2.pinVoltage + 'V' : 'N/A')}
- Threshold: ${s2?.threshold || request.threshold}
- Alarm Status: ${s2?.alarm ? 'TRIGGERED (LEAK DETECTED)' : 'Normal'}

RECENT 15 TELEMETRY SAMPLES:
${JSON.stringify(recentHistory, null, 2)}

SAFETY INSTRUCTIONS & LIMITATIONS:
1. Raw ADC counts represent relative gas concentration, not absolute PPM.
2. The MQ-2 sensor responds to LPG, Butane, Propane, Methane, Alcohol, and Smoke.
3. If both or either sensor is near/above threshold, prioritize immediate human safety.
4. Keep the output organized, crisp, actionable, and structured with:
   - SUMMARY: Brief summary of situation
   - TREND: [stable, increasing, decreasing, or fluctuating]
   - RISK_LEVEL: [SAFE, ELEVATED, HAZARDOUS, or CRITICAL]
   - LOCATION_ANALYSIS: Compare ${s1?.location || 'Kitchen'} vs ${s2?.location || 'Living Room'}
   - EXPLANATION: Plausible explanation for readings
   - PRECAUTIONS: Bullet list of 3-5 immediate safety steps (ventilation, gas cylinder valve shutoff, evacuation if needed)`;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 75000); // 75s for 7B model generation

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
            temperature: 0.3,
            top_p: 0.9,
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

      return this.parseOllamaResponse(rawText, model, request.sensors, request.threshold);
    } catch (err: any) {
      console.warn('Ollama generate failed, using intelligent telemetry fallback:', err);
      // Return a structured analytical fallback when Ollama service is unavailable
      return this.buildTelemetryFallbackReport(err.message, model, request.sensors, request.history, request.threshold);
    }
  }

  /**
   * Parse Ollama LLM text output into structured report fields
   */
  private parseOllamaResponse(
    text: string,
    model: string,
    sensors: SensorNode[],
    threshold: number
  ): OllamaReport {
    const s1 = sensors.find((s) => s.id === 's1') || sensors[0];
    const s2 = sensors.find((s) => s.id === 's2') || sensors[1];

    // Determine trend
    let trend: OllamaReport['trend'] = 'stable';
    if (/increas/i.test(text) || /rising/i.test(text) || /spike/i.test(text)) trend = 'increasing';
    else if (/decreas/i.test(text) || /falling/i.test(text) || /clearing/i.test(text)) trend = 'decreasing';
    else if (/fluctuat/i.test(text) || /unstable/i.test(text) || /jitter/i.test(text)) trend = 'fluctuating';

    // Determine risk level
    let riskLevel: OllamaReport['riskLevel'] = 'SAFE';
    if (/CRITICAL/i.test(text) || (s1?.adc >= threshold || (s2 && s2.adc >= threshold))) {
      riskLevel = 'CRITICAL';
    } else if (/HAZARDOUS/i.test(text) || (s1?.adc >= threshold - 300 || (s2 && s2.adc >= threshold - 300))) {
      riskLevel = 'HAZARDOUS';
    } else if (/ELEVATED/i.test(text) || /WARNING/i.test(text) || (s1?.adc >= threshold - 600)) {
      riskLevel = 'ELEVATED';
    }

    // Extract summary
    const summaryMatch = text.match(/SUMMARY[:\s*-]+([^\n]+(?:\n[^\n]+)?)/i);
    const summary = summaryMatch
      ? summaryMatch[1].trim()
      : text.split('\n\n')[0].replace(/^#+\s*/, '').trim().slice(0, 220);

    // Extract precautions
    const precautions: string[] = [];
    const precautionSection = text.match(/(?:PRECAUTIONS|RECOMMENDATIONS|SAFETY STEPS)[:\s*-]+([\s\S]*?)(?:\n\n[A-Z]|$)/i);
    if (precautionSection) {
      const lines = precautionSection[1].split('\n');
      for (const line of lines) {
        const cleaned = line.replace(/^[\s*\-•\d.]+\s*/, '').trim();
        if (cleaned.length > 5 && cleaned.length < 180) {
          precautions.push(cleaned);
        }
      }
    }
    if (precautions.length === 0) {
      if (riskLevel === 'CRITICAL' || riskLevel === 'HAZARDOUS') {
        precautions.push('Evacuate personnel immediately from the vicinity of elevated gas readings.');
        precautions.push('Shut off the main LPG cylinder / natural gas valve without using electrical switches.');
        precautions.push('Open all external windows and doors to establish cross-ventilation.');
        precautions.push('Avoid operating light switches, phones, or any spark-producing items in the area.');
      } else {
        precautions.push('Maintain regular room ventilation in both cooking and storage zones.');
        precautions.push('Keep MQ-2 sensors clean and free from oil residue or aerosol exposure.');
        precautions.push('Monitor real-time trend line for continuous baseline stability.');
      }
    }

    // Build location assessments
    const locations: OllamaLocationAssessment[] = [
      {
        location: s1?.location || 'Kitchen / Cooking Area',
        sensorId: 's1',
        adc: s1?.adc || 0,
        risk: (s1?.adc || 0) >= threshold ? 'CRITICAL' : (s1?.adc || 0) >= threshold - 400 ? 'ELEVATED' : 'SAFE',
        observation: (s1?.adc || 0) >= threshold
          ? 'Gas threshold breached. Strong concentration detected near primary sensor.'
          : (s1?.adc || 0) >= threshold - 400
          ? 'Moderate reading detected; air quality experiencing slight reduction.'
          : 'Baseline normal clean-air readings observed.',
      },
    ];

    if (s2) {
      locations.push({
        location: s2.location || 'Living Room / Cylinder Storage',
        sensorId: 's2',
        adc: s2.adc,
        risk: s2.adc >= threshold ? 'CRITICAL' : s2.adc >= threshold - 400 ? 'ELEVATED' : 'SAFE',
        observation: s2.adc >= threshold
          ? 'Gas threshold breached. Concentration elevated in secondary zone.'
          : s2.adc >= threshold - 400
          ? 'Noticeable elevation compared to typical baseline.'
          : 'Normal baseline air condition in secondary zone.',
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
      precautions: precautions.slice(0, 5),
      rawResponse: text,
      isMock: false,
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
    threshold: number
  ): OllamaReport {
    const s1 = sensors.find((s) => s.id === 's1') || sensors[0];
    const s2 = sensors.find((s) => s.id === 's2') || sensors[1];

    const maxAdc = Math.max(s1?.adc || 0, s2?.adc || 0);
    const isAlarm = maxAdc >= threshold;
    const isElevated = maxAdc >= threshold - 400;

    const riskLevel: OllamaReport['riskLevel'] = isAlarm
      ? 'CRITICAL'
      : isElevated
      ? 'ELEVATED'
      : 'SAFE';

    // Calculate slope from history
    let trend: OllamaReport['trend'] = 'stable';
    if (history.length >= 4) {
      const recent = history.slice(-4).map((h) => h.adc);
      const delta = recent[recent.length - 1] - recent[0];
      if (delta > 120) trend = 'increasing';
      else if (delta < -120) trend = 'decreasing';
      else trend = 'stable';
    }

    const locations: OllamaLocationAssessment[] = [
      {
        location: s1?.location || 'Kitchen / Cooking Area',
        sensorId: 's1',
        adc: s1?.adc || 0,
        risk: (s1?.adc || 0) >= threshold ? 'CRITICAL' : (s1?.adc || 0) >= threshold - 400 ? 'ELEVATED' : 'SAFE',
        observation: (s1?.adc || 0) >= threshold
          ? 'Sensor 1 reading crossed calibrated alarm trip point.'
          : 'Clean atmospheric levels detected on primary sensor.',
      },
    ];

    if (s2) {
      locations.push({
        location: s2.location || 'Living Room / Cylinder Storage',
        sensorId: 's2',
        adc: s2.adc,
        risk: s2.adc >= threshold ? 'CRITICAL' : s2.adc >= threshold - 400 ? 'ELEVATED' : 'SAFE',
        observation: s2.adc >= threshold
          ? 'Sensor 2 reading crossed threshold; potential gas accumulation.'
          : 'Clean atmospheric levels detected on secondary sensor.',
      });
    }

    const summary = isAlarm
      ? `CRITICAL ALERT: Gas concentrations have crossed warning threshold (${threshold} ADC) on active sensor channels. Immediate preventative measures required.`
      : isElevated
      ? `ELEVATED READING: Elevated ADC counts observed above clean air baseline. Monitor trend closely.`
      : `NORMAL ATMOSPHERE: All sensor locations (${sensors.map((s) => s.location).join(', ')}) report safe baseline conditions.`;

    const precautions = isAlarm
      ? [
          'Immediately open all doors and windows to dissipate gas build-up.',
          'Shut off main regulator / isolation valve on LPG cylinder or gas pipeline.',
          'DO NOT flip any light switches, electrical appliances, or start flames.',
          'Evacuate personnel and pets from the enclosure immediately.',
        ]
      : [
          'Maintain regular air ventilation across kitchen and utility spaces.',
          'Verify MQ-2 heater coil has warmed up to normal operating temperature (~2-5 mins).',
          'Periodically inspect flexible gas tubing for mechanical wear or cracking.',
        ];

    const explanation = `### Telemetry Safety Diagnostic Report
*Generated via AERIS Rule Engine (Ollama: ${reason})*

**Multi-Location Overview:**
- **${s1?.name || 'Sensor 1'} (${s1?.location || 'Kitchen'}):** ${s1?.adc || 0} ADC (${s1?.sensorVoltage ? s1.sensorVoltage + 'V' : 'Normal'})
${s2 ? `- **${s2.name || 'Sensor 2'} (${s2.location || 'Living Room'}):** ${s2.adc} ADC (${s2.sensorVoltage ? s2.sensorVoltage + 'V' : 'Normal'})` : ''}

**Current Assessment:**
The system analyzed the latest ${history.length} samples. Trend status is **${trend.toUpperCase()}**.
${isAlarm ? '⚠️ Gas threshold breached! Buzzer and emergency indicators active.' : '✓ All sensors within safe parameters.'}
`;

    return {
      id: `rep-fallback-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      model: `${model} (Safety Fallback)`,
      trend,
      riskLevel,
      summary,
      explanation,
      locations,
      precautions,
      rawResponse: explanation,
      isMock: true,
    };
  }
}

export const ollamaService = new OllamaService();

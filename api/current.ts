import type { VercelRequest, VercelResponse } from '@vercel/node';

export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // @ts-ignore
  const record = globalThis.__aeris_latest_telemetry;
  if (!record) {
    return res.status(200).json({
      adc: 2815,
      val: 2815,
      pinVoltage: 2.27,
      sensorVoltage: 3.63,
      threshold: 3200,
      thresholdLow: 3000,
      alarm: false,
      ready: true,
      updatedAt: new Date().toISOString(),
      deviceOnline: false,
      isSimulatedFallback: true,
    });
  }

  const age = Date.now() - new Date(record.updatedAt).getTime();
  return res.status(200).json({
    ...record,
    deviceOnline: age < 12000,
  });
}

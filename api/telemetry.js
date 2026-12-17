import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

const RATE_WINDOW_MS = 300000; // 5 minutes
const RATE_MAX_REQUESTS = 10;
const rateLimitCache = new Map();

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (process.env.ENABLE_TELEMETRY === 'false') {
    return res.status(200).json({ success: true, disabled: true });
  }

  if (!supabase) {
    console.error('Telemetry Config Error: Missing SUPABASE_URL or SERVICE_ROLE_KEY');
    return res.status(500).json({ error: 'Telemetry service misconfigured' });
  }

  const rawIp = req.headers['x-forwarded-for'];
  const ip =
    (Array.isArray(rawIp) ? rawIp[0] : rawIp)?.split(',')[0]?.trim() ||
    req.socket?.remoteAddress ||
    'unknown';
  const now = Date.now();

  // Prune stale entries so warm serverless instances don't grow unbounded
  if (rateLimitCache.size > 1000) {
    for (const [key, entry] of rateLimitCache.entries()) {
      if (now - entry.lastRequest >= RATE_WINDOW_MS) {
        rateLimitCache.delete(key);
      }
    }
  }

  const existing = rateLimitCache.get(ip);
  if (existing && now - existing.lastRequest < RATE_WINDOW_MS) {
    if (existing.count >= RATE_MAX_REQUESTS) {
      return res.status(429).json({ error: 'Rate limit exceeded' });
    }
    rateLimitCache.set(ip, { count: existing.count + 1, lastRequest: now });
  } else {
    rateLimitCache.set(ip, { count: 1, lastRequest: now });
  }

  try {
    const payload = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ error: 'Invalid payload' });
    }

    if (payload.event === 'attempt_submit') {
      if (!Number.isInteger(payload.scoreK) || payload.scoreK < 0 || payload.scoreK > 6) {
        return res.status(400).json({ error: 'Invalid score' });
      }
      if (!Number.isInteger(payload.attemptNum) || payload.attemptNum < 1 || payload.attemptNum > 5) {
        return res.status(400).json({ error: 'Invalid attempt limit' });
      }
      if (typeof payload.puzzleId !== 'number' || !Number.isInteger(payload.puzzleId)) {
        return res.status(400).json({ error: 'Invalid format' });
      }
      if (
        payload.timeOnAttemptMs !== undefined &&
        payload.timeOnAttemptMs !== null &&
        (typeof payload.timeOnAttemptMs !== 'number' ||
          payload.timeOnAttemptMs < 0 ||
          payload.timeOnAttemptMs > 86400000)
      ) {
        return res.status(400).json({ error: 'Invalid time duration' });
      }
    }

    const { error } = await supabase.from('telemetry_events').insert([
      {
        anon_id: payload.anonId ?? null,
        event_type: payload.event ?? null,
        puzzle_id: payload.puzzleId ?? null,
        attempt_num: payload.attemptNum ?? null,
        score_k: payload.scoreK ?? null,
        time_elapsed_ms: payload.timeOnAttemptMs ?? payload.totalTimeElapsedMs ?? null,
        device_type: payload.deviceType ?? null
      }
    ]);

    if (error) throw error;

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('Telemetry Error:', error);
    return res.status(500).json({ error: 'Failed to log telemetry' });
  }
}

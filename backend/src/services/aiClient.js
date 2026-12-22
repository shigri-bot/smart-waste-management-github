const cfg = require('../config/env');
const logger = require('../utils/logger');

async function call(path, { method = 'GET', body, timeoutMs = 20000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.ai.url}${path}`, {
      method, signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'X-AI-Key': cfg.ai.key },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(json.error || `AI service error ${res.status}`), { status: 502 });
    return json;
  } catch (e) {
    if (e.name === 'AbortError' || e.cause || e.message === 'fetch failed') {
      logger.warn('AI service unreachable:', e.message);
      throw Object.assign(new Error('AI service is unavailable'), { status: 503 });
    }
    throw e;
  } finally { clearTimeout(t); }
}
module.exports = { predict: (b) => call('/predict', { method: 'POST', body: b }),
  train: (b) => call('/train', { method: 'POST', body: b, timeoutMs: 120000 }),
  status: () => call('/model/status'),
  route: (b) => call('/route', { method: 'POST', body: b, timeoutMs: 30000 }) };

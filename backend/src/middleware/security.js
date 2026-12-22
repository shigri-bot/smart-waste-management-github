const rateLimit = require('express-rate-limit');

const apiLimiter = rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false,
  message: { success: false, error: 'Too many requests, slow down.' } });
const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false,
  message: { success: false, error: 'Too many login attempts. Try again in 15 minutes.' } });
const iotLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => req.headers['x-device-key'] || req.ip,
  message: { success: false, error: 'Device is sending too fast.' } });

const SECRET_KEYS = new Set(['password', 'currentPassword', 'newPassword', 'token', 'key']);
/** Strip Mongo operator keys ($ne, $gt, ...) and dotted keys from body/query/params (NoSQL-injection defence). */
function stripOperators(v) {
  if (Array.isArray(v)) return v.map(stripOperators);
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) { if (k.startsWith('$') || k.includes('.')) continue; out[k] = stripOperators(x); }
    return out;
  }
  return v;
}
/** Neutralise HTML in body strings (defence in depth - React also escapes output). Passwords/tokens are left untouched. */
function sanitizeBody(req, _res, next) {
  const clean = (v, key) => {
    if (typeof v === 'string') return SECRET_KEYS.has(key) ? v : v.replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
    if (Array.isArray(v)) return v.map((x) => clean(x, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x, k)]));
    return v;
  };
  if (req.body && typeof req.body === 'object') req.body = clean(stripOperators(req.body));
  if (req.query && typeof req.query === 'object') { const q = stripOperators(req.query); for (const k of Object.keys(req.query)) delete req.query[k]; Object.assign(req.query, q); }
  next();
}
module.exports = { apiLimiter, authLimiter, iotLimiter, sanitizeBody };

/** Helpers for reading environment values defensively (inline comments, quotes, stray whitespace, bad durations). */

/** 'abc   # note' -> 'abc'; '"abc"' -> 'abc'. A '#' is only a comment when preceded by whitespace (secrets may contain '#'). */
function cleanValue(v) {
  if (v == null) return undefined;
  let s = String(v).trim();
  if (/^(["']).*\1$/.test(s)) return s.slice(1, -1).trim();
  s = s.replace(/\s+#.*$/, '').trim();
  return s === '' ? undefined : s;
}

const DURATION = /^\d+(\.\d+)?\s*(ms|s|m|h|d|w|y)?$/i;
/** Valid jsonwebtoken/ms duration ('15m', '8h', '900') or the fallback. Returns { value, ok }. */
function parseDuration(raw, fallback) {
  const v = cleanValue(raw);
  if (v === undefined) return { value: fallback, ok: true };
  return DURATION.test(v) ? { value: /^\d+(\.\d+)?$/.test(v) ? Number(v) : v.replace(/\s+/g, ''), ok: true } : { value: fallback, ok: false, raw: v };
}
function parsePositive(raw, fallback) {
  const n = Number(cleanValue(raw));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
module.exports = { cleanValue, parseDuration, parsePositive };

/** Small helpers for calling free public APIs politely. */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Run calls one at a time, at least `gapMs` apart. */
function throttled(gapMs) {
  let chain = Promise.resolve(), last = 0;
  return (fn) => {
    const next = chain.then(async () => { const wait = last + gapMs - Date.now(); if (wait > 0) await sleep(wait); last = Date.now(); return fn(); });
    chain = next.catch(() => {});
    return next;
  };
}
async function getJson(url, headers = {}) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
function cache(ttlMs, max = 500) {
  const m = new Map();
  return {
    get: (k) => { const e = m.get(k); return e && e.until > Date.now() ? e.v : undefined; },
    set: (k, v) => { if (m.size >= max) m.delete(m.keys().next().value); m.set(k, { v, until: Date.now() + ttlMs }); return v; },
  };
}
module.exports = { throttled, getJson, cache };

/**
 * OSRM road routing (https://project-osrm.org). The default public server is a DEMO: max ~1 request/s, no SLA,
 * non-commercial use. Set OSRM_URL to your own instance for real operations, or OSRM_URL=off to disable.
 * No traffic data. Returns null on any failure so callers fall back to a labelled straight-line estimate.
 */
const logger = require('../utils/logger');
const { throttled, getJson, cache } = require('../utils/external');

const queue = throttled(1100);
const seen = cache(10 * 60_000);
let coolUntil = 0;

async function route(points) {
  const base = (process.env.OSRM_URL || 'https://router.project-osrm.org').replace(/\/$/, '');
  if (base === 'off' || points.length < 2 || points.length > 80 || Date.now() < coolUntil) return null;
  const coords = points.map((p) => `${Number(p.lng).toFixed(4)},${Number(p.lat).toFixed(4)}`).join(';'); // ~11 m
  const key = points.map((p) => `${Number(p.lat).toFixed(3)},${Number(p.lng).toFixed(3)}`).join(';');    // cache ~110 m
  const hit = seen.get(key);
  if (hit) return hit;
  try {
    const out = await queue(() => getJson(`${base}/route/v1/driving/${coords}?overview=full&geometries=geojson`));
    const r = out.routes?.[0];
    if (out.code !== 'Ok' || !r) throw new Error(out.code || 'no route');
    return seen.set(key, { distance_km: r.distance / 1000, duration_min: r.duration / 60, legs: (r.legs || []).map((l) => ({ distance_km: l.distance / 1000, duration_min: l.duration / 60 })), geometry: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]) });
  } catch (e) {
    coolUntil = Date.now() + 60_000;
    logger.warn('OSRM unavailable, using straight-line estimate:', e.message);
    return null;
  }
}
module.exports = { route };

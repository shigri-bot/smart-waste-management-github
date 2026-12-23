/**
 * Nominatim geocoding. Usage policy (must be followed): https://operations.osmfoundation.org/policies/nominatim/
 * At most 1 request/s for the whole application, identify yourself, cache, no autocomplete, no bulk or periodic jobs.
 * So this is only called when a person presses a button, and stays disabled until GEOCODING_CONTACT_EMAIL is set.
 * The throttle is per process: run a single API instance, or host your own Nominatim.
 */
const { throttled, getJson, cache } = require('../utils/external');
const { HttpError } = require('../utils/errors');

const queue = throttled(1100);
const seen = cache(24 * 3600_000);

async function call(path) {
  const email = process.env.GEOCODING_CONTACT_EMAIL;
  if (!email) throw new HttpError(503, 'Geocoding is off: set GEOCODING_CONTACT_EMAIL in backend/.env. Coordinates can still be typed in.');
  const hit = seen.get(path);
  if (hit) return hit;
  const base = (process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
  try {
    return seen.set(path, await queue(() => getJson(`${base}${path}`, { 'User-Agent': `SmartWasteManagement/1.0 (${email})` })));
  } catch (e) { throw new HttpError(502, `Geocoding service unavailable (${e.message}). Enter coordinates manually.`); }
}
const search = async (q) => (await call(`/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`))
  .map((r) => ({ name: r.display_name, lat: Number(r.lat), lng: Number(r.lon) }));
const reverse = async (lat, lng) => { const r = await call(`/reverse?format=jsonv2&lat=${lat}&lon=${lng}`); return { name: r.display_name || null, lat, lng }; };
module.exports = { search, reverse };

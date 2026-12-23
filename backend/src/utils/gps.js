/** Pure GPS helpers (unit-tested without a database). */
const { haversine } = require('./geo');

const MAX_FUTURE_MS = 2 * 60_000;
const MAX_AGE_MS = 24 * 3600_000;   // buffered fixes older than this are refused
const MAX_ACCURACY_M = 100;
const MAX_HDOP = 10;
const MAX_KMH = 160;                // faster than this between two fixes is a GPS jump, not a truck

/** Returns { at } or { error } for a fix that already passed schema validation. */
function checkFix(p, now = Date.now()) {
  const at = p.timestamp ? new Date(p.timestamp) : new Date(now);
  if (at.getTime() - now > MAX_FUTURE_MS) return { error: 'GPS timestamp is in the future' };
  if (now - at.getTime() > MAX_AGE_MS) return { error: 'GPS reading is too old (stale)' };
  if (p.accuracy != null && p.accuracy > MAX_ACCURACY_M) return { error: `GPS accuracy too poor (${p.accuracy} m)` };
  if (p.hdop != null && p.hdop > MAX_HDOP) return { error: `GPS dilution too high (HDOP ${p.hdop})` };
  return { at };
}

/**
 * Distance to add for a new fix relative to the last COUNTED point.
 * Returns { km, anchor }: jitter while parked and impossible jumps add nothing and keep the old anchor.
 */
function trackStep(anchor, fix) {
  const next = { lat: fix.lat, lng: fix.lng, at: fix.at };
  if (!anchor || anchor.lat == null) return { km: 0, anchor: next };
  const ms = new Date(fix.at) - new Date(anchor.at);
  if (ms <= 0) return { km: 0, anchor: null };          // out of order: ignore
  const km = haversine(anchor, fix);
  const noiseM = Math.max(15, fix.accuracy ?? (fix.hdop != null ? fix.hdop * 5 : 0));
  if (km * 1000 < noiseM) return { km: 0, anchor: null };
  if (km / (ms / 3600_000) > MAX_KMH) return { km: 0, anchor: null };
  return { km, anchor: next };
}

/** Vehicle state shown on the map. */
function vehicleState(v, settings, now = Date.now()) {
  const limit = Number(settings.gps_offline_seconds) * 1000;
  const fresh = (d) => !!d && now - new Date(d).getTime() <= limit;
  const hasFix = v.last_lat != null && v.last_fix !== false && fresh(v.last_location_at);
  const fix_status = hasFix ? 'fix' : (v.last_fix === false && fresh(v.last_seen_at)) ? 'no_fix' : v.last_lat != null ? 'lost' : 'never';
  let status = 'offline';
  if (v.status === 'maintenance') status = 'maintenance';
  else if (hasFix) status = (v.last_speed_kmh ?? 0) >= Number(settings.moving_speed_kmh) ? 'moving' : 'stopped';
  return { status, fix_status };
}
module.exports = { checkFix, trackStep, vehicleState, MAX_ACCURACY_M, MAX_AGE_MS };

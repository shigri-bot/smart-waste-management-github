#!/usr/bin/env node
/**
 * IoT SIMULATOR - virtual bins and virtual GPS vehicles. Everything it sends is SIMULATED. No dependencies (Node 18+).
 * The server labels data from the DEVICE RECORD (is_simulated), so only use simulated devices here: the ones in
 * devices.json (created by `npm run seed` and `npm run sim:trackers`). Never put a real device's key in that file.
 *
 *   node simulator.js [--api URL] [--interval 10] [--speed 60] [--gps-interval 5] [--kmh 30]
 *                     [--bins N] [--vehicles N] [--offline BIN-003,SIM-GPS-002] [--invalid-rate 0.05] [--outage 0.02]
 *   --speed         simulated minutes of bin filling per tick
 *   --offline       these devices never send (to test offline alerts)
 *   --invalid-rate  share of messages that are deliberately invalid (server must reject them)
 *   --outage        chance per tick that a device loses its network for ~3 ticks (GPS fixes are buffered and re-sent)
 */
const fs = require('fs'); const path = require('path');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const API = arg('api', 'http://localhost:5000'), INTERVAL = Number(arg('interval', 10)), SPEED = Number(arg('speed', 60));
const GPS_INTERVAL = Number(arg('gps-interval', 5)), KMH = Number(arg('kmh', 30));
const INVALID = Number(arg('invalid-rate', 0)), OUTAGE = Number(arg('outage', 0));
const OFFLINE = new Set(String(arg('offline', '')).split(',').filter(Boolean));
const file = path.join(__dirname, 'devices.json');
if (!fs.existsSync(file)) { console.error('devices.json not found. Run `npm run seed` in backend/ first.'); process.exit(1); }
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const bins = (data.devices || []).slice(0, Number(arg('bins', Infinity))).map((d) => ({ ...d, level: 5 + Math.random() * 60, rate: 0.5 + Math.random() * 1.6, down: 0 }));

// Loop of demo points around Islamabad. Movement is a straight line between them (not roads).
const LOOP = [[33.6844, 73.0479], [33.6900, 73.0360], [33.6960, 73.0100], [33.7040, 72.9740], [33.6990, 72.9840], [33.7215, 73.0560], [33.7294, 73.0931], [33.7100, 73.0640]];
const trucks = (data.trackers || []).slice(0, Number(arg('vehicles', Infinity))).map((d, i) => {
  const at = (i * 3) % LOOP.length;
  return { ...d, lat: LOOP[at][0], lng: LOOP[at][1], next: (at + 1) % LOOP.length, wait: 0, queue: [], down: 0 };
});
console.log(`[SIMULATED] ${bins.length} virtual bins, ${trucks.length} virtual vehicles -> ${API}`);
if (!trucks.length) console.log('[SIMULATED] No virtual vehicles: run `npm run sim:trackers` in backend/ to add some.');

const chance = (p) => Math.random() < p;
/** True while this device's simulated network is down. */
function interrupted(d) {
  if (d.down > 0) { d.down--; return true; }
  if (chance(OUTAGE)) { d.down = 3; console.log(`[SIMULATED] ${d.deviceId} network interruption`); return true; }
  return false;
}
async function send(url, device, body) {
  try {
    const res = await fetch(`${API}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device-Key': device.apiKey }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    if (!res.ok) console.warn(`[SIMULATED] ${device.deviceId} rejected: ${res.status} ${(await res.text()).slice(0, 120)}`);
    return res.status;
  } catch (e) { console.warn(`[SIMULATED] ${device.deviceId} unreachable: ${e.message}`); return 0; }
}
const common = () => ({ rssi: -55 - Math.round(Math.random() * 20), firmware: 'simulator-2.0', uptime: Math.round(process.uptime()) });

async function binTick() {
  for (const s of bins) {
    const hour = new Date().getHours();
    s.level += ((s.rate * (hour >= 8 && hour <= 20 ? 1.4 : 0.5)) * SPEED) / 60 + (Math.random() - 0.4) * 0.3;
    if (s.level >= 98) { s.level = 3 + Math.random() * 4; console.log(`[SIMULATED] ${s.deviceId} emptied (virtual collection)`); }
    s.level = Math.min(100, Math.max(0, s.level));
    if (OFFLINE.has(s.deviceId) || interrupted(s)) continue;
    let distance = Math.max(2, +(100 * (1 - s.level / 100) + (Math.random() - 0.5) * 0.6).toFixed(1));
    if (chance(INVALID)) { distance = 999; console.log(`[SIMULATED] ${s.deviceId} sending an INVALID reading`); }
    await send('/api/iot/sensor-data', s, { deviceId: s.deviceId, distance, timestamp: new Date().toISOString(), ...common() });
  }
}

async function truckTick() {
  for (const t of trucks) {
    let speed = 0;
    if (t.wait > 0) t.wait--;
    else {
      const [lat, lng] = LOOP[t.next];
      const dx = (lng - t.lng) * 111.32 * Math.cos((t.lat * Math.PI) / 180), dy = (lat - t.lat) * 110.57;
      const km = Math.hypot(dx, dy), step = (KMH * GPS_INTERVAL) / 3600;
      if (km <= step) { t.lat = lat; t.lng = lng; t.next = (t.next + 1) % LOOP.length; t.wait = 6; }
      else { t.lat += ((lat - t.lat) * step) / km; t.lng += ((lng - t.lng) * step) / km; speed = KMH + (Math.random() - 0.5) * 6; }
    }
    if (OFFLINE.has(t.deviceId)) continue;
    t.queue.push({ deviceId: t.deviceId, latitude: +t.lat.toFixed(6), longitude: +t.lng.toFixed(6), speed: +speed.toFixed(1), accuracy: 5, satellites: 9, timestamp: new Date().toISOString() });
    if (t.queue.length > 360) t.queue.shift();
    if (interrupted(t)) continue;
    if (chance(INVALID)) { console.log(`[SIMULATED] ${t.deviceId} sending INVALID coordinates`); await send('/api/iot/vehicle-location', t, { ...t.queue[t.queue.length - 1], latitude: 123 }); }
    for (let n = 0; n < 5 && t.queue.length; n++) { // oldest first, like the firmware
      const status = await send('/api/iot/vehicle-location', t, { ...t.queue[0], ...common() });
      if (status === 0 || status === 429 || status >= 500) break;
      t.queue.shift();
    }
  }
}

/** Run a tick again only after the previous one finished. */
const loop = async (fn, seconds) => { await fn(); setTimeout(() => loop(fn, seconds), seconds * 1000); };
loop(binTick, INTERVAL);
if (trucks.length) loop(truckTick, GPS_INTERVAL);

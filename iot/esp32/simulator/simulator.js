#!/usr/bin/env node
/**
 * IoT SIMULATOR - stands in for ESP32 hardware. Needs no dependencies (Node 18+).
 * Only devices registered with is_simulated=TRUE (the seeded BIN-xxx devices) are flagged as simulated in the
 * database; the server decides that from the device record, not from this script, so simulated data can never be
 * mistaken for hardware readings.
 *
 *   node simulator.js [--api http://localhost:5000] [--interval 10] [--speed 60]
 *   --interval  seconds between sends     --speed  simulated minutes that pass per real tick
 */
const fs = require('fs'); const path = require('path');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
const API = arg('api', 'http://localhost:5000'), INTERVAL = Number(arg('interval', 10)), SPEED = Number(arg('speed', 60));
const file = path.join(__dirname, 'devices.json');
if (!fs.existsSync(file)) { console.error('devices.json not found. Run `npm run seed` in backend/ first.'); process.exit(1); }
const { devices } = JSON.parse(fs.readFileSync(file, 'utf8'));
const EMPTY_CM = 100;
const state = devices.map((d) => ({ ...d, level: 5 + Math.random() * 60, rate: 0.5 + Math.random() * 1.6 }));
console.log(`[SIMULATOR] ${state.length} virtual bins -> ${API} every ${INTERVAL}s (1 tick = ${SPEED} simulated min)`);

async function tick() {
  for (const s of state) {
    const hour = new Date().getHours();
    s.level += ((s.rate * (hour >= 8 && hour <= 20 ? 1.4 : 0.5)) * SPEED) / 60 + (Math.random() - 0.4) * 0.3;
    if (s.level >= 98) { s.level = 3 + Math.random() * 4; console.log(`[SIMULATOR] ${s.deviceId} emptied (virtual collection)`); }
    s.level = Math.min(100, Math.max(0, s.level));
    const distance = +(EMPTY_CM * (1 - s.level / 100) + (Math.random() - 0.5) * 0.6).toFixed(1);
    try {
      const res = await fetch(`${API}/api/iot/sensor-data`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Key': s.apiKey },
        body: JSON.stringify({ deviceId: s.deviceId, distance: Math.max(2, distance), wasteLevel: +s.level.toFixed(1), timestamp: new Date().toISOString(), rssi: -55 - Math.round(Math.random() * 20), firmware: 'simulator-1.0', uptime: Math.round(process.uptime()) }) });
      if (!res.ok) console.warn(`[SIMULATOR] ${s.deviceId} rejected: ${res.status} ${(await res.text()).slice(0, 120)}`);
    } catch (e) { console.warn(`[SIMULATOR] ${s.deviceId} unreachable: ${e.message}`); }
  }
}
tick(); setInterval(tick, INTERVAL * 1000);

#!/usr/bin/env node
/**
 * Gateway for off-the-shelf GPS trackers. Traccar (open source, https://www.traccar.org) speaks the trackers' own TCP/UDP
 * protocols and forwards JSON here; this bridge converts it to POST /api/iot/vehicle-location. No dependencies (Node 18+).
 *
 *   devices.json (next to this file):  { "<tracker IMEI / Traccar identifier>": { "deviceId": "GPS-VEHICLE-002", "apiKey": "..." } }
 *   BRIDGE_TOKEN=secret API_URL=http://localhost:5000 node traccar-bridge.js
 */
const http = require('http'); const fs = require('fs'); const path = require('path');

/** Traccar "json" forward -> our payload. Traccar speed is in knots. */
function convert({ position: p, device }, map) {
  const entry = map[device?.uniqueId];
  if (!entry || !p) return null;
  const a = p.attributes || {};
  const out = { deviceId: entry.deviceId, fix: p.valid !== false };
  if (out.fix) {
    Object.assign(out, { latitude: p.latitude, longitude: p.longitude, speed: Math.min(200, Math.round((p.speed || 0) * 1.852 * 10) / 10), timestamp: new Date(p.fixTime).toISOString() });
    if (p.accuracy > 0) out.accuracy = p.accuracy;
    if (p.course >= 0 && p.course <= 360) out.heading = p.course;
  }
  if (Number.isInteger(a.sat)) out.satellites = a.sat;
  if (a.batteryLevel >= 0 && a.batteryLevel <= 100) out.battery = a.batteryLevel;
  return { key: entry.apiKey, body: out };
}

function start() {
  const map = JSON.parse(fs.readFileSync(path.join(__dirname, 'devices.json'), 'utf8'));
  const api = (process.env.API_URL || 'http://localhost:5000').replace(/\/$/, '');
  const token = process.env.BRIDGE_TOKEN;
  const port = Number(process.env.BRIDGE_PORT) || 8090;
  const host = process.env.BRIDGE_HOST || '127.0.0.1';
  if (!token && host !== '127.0.0.1') { console.error('Set BRIDGE_TOKEN before listening on a network interface.'); process.exit(1); }
  http.createServer((req, res) => {
    const reply = (code) => { res.writeHead(code); res.end(); };
    if (req.method !== 'POST' || (token && req.headers.authorization !== `Bearer ${token}`)) return reply(401);
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 100_000) req.destroy(); });
    req.on('end', async () => {
      try {
        const msg = convert(JSON.parse(raw), map);
        if (!msg) { console.warn('Unknown tracker identifier - add it to devices.json'); return reply(200); }
        const r = await fetch(`${api}/api/iot/vehicle-location`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device-Key': msg.key }, body: JSON.stringify(msg.body), signal: AbortSignal.timeout(8000) });
        if (!r.ok) console.warn(`${msg.body.deviceId}: ${r.status} ${(await r.text()).slice(0, 150)}`);
        return reply(r.status === 429 || r.status >= 500 ? 502 : 200); // 502 makes Traccar retry (forward.retry.enable)
      } catch (e) { console.warn('bridge error:', e.message); return reply(502); }
    });
    return null;
  }).listen(port, host, () => console.log(`Traccar bridge on ${host}:${port} -> ${api}`));
}
if (require.main === module) start();
module.exports = { convert };

/**
 * Hardware-to-dashboard scenarios through the real Express app, Socket.IO and Nodemailer, sending exactly what the
 * firmware sends. The database is an in-memory stand-in (see helpers/memoryDb.js). No physical hardware involved.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { io: connectSocket } = require('socket.io-client');
const smtp = require('./helpers/smtpSink');

let base, server, mail, M, jobs, sockets, admin;
const ctx = {};
const events = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (path, { method = 'GET', body, token = admin, key } = {}) => {
  const r = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token && !key ? { Authorization: `Bearer ${token}` } : {}), ...(key ? { 'X-Device-Key': key } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, data: json.data, error: json.error };
};
const fix = (lat, lng, extra = {}, deviceId = 'GPS-VEHICLE-001') => ({ deviceId, latitude: lat, longitude: lng, speed: 30, accuracy: 5, satellites: 9, timestamp: new Date().toISOString(), ...extra });
const gpsPost = (body, key = ctx.gpsKey) => call('/iot/vehicle-location', { method: 'POST', key, body });
const seen = (name) => events.filter((e) => e[0] === name).map((e) => e[1]);

test.before(async () => {
  mail = await smtp.start();
  Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URI: 'memory://', JWT_SECRET: 'test-secret-test-secret-test-secret-1234', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(mail.port),
    SMTP_USER: '', OSRM_URL: 'off', WEATHER_ENABLED: 'false', GEOCODING_CONTACT_EMAIL: '', ALERT_EMAIL_TO: '', TWILIO_ACCOUNT_SID: '' });
  M = require('../models');
  require('./helpers/memoryDb').install();
  jobs = require('../jobs');
  sockets = require('../sockets');
  server = http.createServer(require('../app'));
  sockets.init(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const bcrypt = require('bcryptjs');
  const u = await M.User.create({ email: 'admin@test.pk', password_hash: await bcrypt.hash('Passw0rd!x', 4), role: 'admin', full_name: 'Test Admin' });
  admin = require('../middleware/auth').signToken({ id: u._id, role: 'admin' });
  ctx.socket = connectSocket(base, { auth: { token: admin }, transports: ['websocket'] });
  ctx.socket.onAny((name, payload) => events.push([name, payload]));
  await new Promise((r, j) => { ctx.socket.on('connect', r); ctx.socket.on('connect_error', j); });
});
test.after(async () => { ctx.socket.close(); sockets.close(); server.close(); mail.close(); });

test('1+2+12: a bin sensor reading is calibrated by the server and pushed over Socket.IO', async () => {
  const bin = await call('/bins', { method: 'POST', body: { bin_code: 'B-1', name: 'Test bin', location_text: 'F-6', latitude: 33.72, longitude: 73.09, empty_distance_cm: 100, full_distance_cm: 0, device_id: 'BIN-001' } });
  assert.strictEqual(bin.status, 201, bin.error);
  ctx.binId = bin.data.bin.id; ctx.binKey = bin.data.device_api_key;
  const r = await call('/iot/sensor-data', { method: 'POST', key: ctx.binKey, body: { deviceId: 'BIN-001', distance: 30, wasteLevel: 5, battery: 88, rssi: -60 } });
  assert.strictEqual(r.status, 201, r.error);
  assert.strictEqual(r.data.waste_level, 70);
  assert.strictEqual(r.data.is_simulated, false);
  await wait(100);
  assert.strictEqual(seen('bin:update').at(-1).waste_level, 70);
  assert.ok(seen('bin:updated').length && seen('device:online').length);
  const err = await call('/iot/sensor-data', { method: 'POST', key: ctx.binKey, body: { deviceId: 'BIN-001', sensorError: true } });
  assert.strictEqual(err.status, 201);
  assert.strictEqual((await call('/iot/sensor-data', { method: 'POST', key: ctx.binKey, body: { deviceId: 'BIN-001' } })).status, 422);
});

test('9: trackers need their own key, the right type and the right vehicle', async () => {
  for (const reg of ['ICT-1', 'ICT-2']) assert.strictEqual((await call('/vehicles', { method: 'POST', body: { reg_number: reg, vehicle_type: 'Truck', capacity_liters: 6000 } })).status, 201);
  [ctx.v1, ctx.v2] = (await call('/vehicles')).data.map((v) => v.id);
  const d = await call('/sensors', { method: 'POST', body: { device_id: 'GPS-VEHICLE-001', device_type: 'gps_tracker', vehicle_id: ctx.v1 } });
  assert.strictEqual(d.status, 201, d.error); ctx.gpsKey = d.data.device_api_key; ctx.gpsId = d.data.id;
  const s = await call('/sensors', { method: 'POST', body: { device_id: 'SIM-GPS-002', device_type: 'gps_tracker', vehicle_id: ctx.v2, is_simulated: true } });
  ctx.simKey = s.data.device_api_key;
  assert.strictEqual((await call('/sensors', { method: 'POST', body: { device_id: 'GPS-X', device_type: 'gps_tracker', vehicle_id: ctx.v1 } })).status, 409, 'one tracker per vehicle');
  assert.strictEqual((await gpsPost(fix(33.68, 73.04), 'wrong')).status, 401);
  assert.strictEqual((await gpsPost(fix(33.68, 73.04, {}, 'BIN-001'), ctx.binKey)).status, 403, 'bin sensor cannot report GPS');
  assert.strictEqual((await gpsPost(fix(33.68, 73.04, { vehicleId: 'ICT-2' }))).status, 403);
});

test('8: invalid and stale GPS readings are rejected', async () => {
  for (const bad of [fix(123, 73), fix(0, 0), fix(null, null), fix(33.68, 73.04, { timestamp: new Date(Date.now() - 2 * 86400_000).toISOString() }),
    fix(33.68, 73.04, { timestamp: new Date(Date.now() + 600_000).toISOString() }), fix(33.68, 73.04, { accuracy: 500 })]) {
    assert.strictEqual((await gpsPost(bad)).status, 422, JSON.stringify(bad));
  }
  assert.strictEqual(await M.VehiclePosition.countDocuments(), 0);
});

test('3+4+5+6+13: two vehicles are tracked, stored, pushed live and labelled by source', async () => {
  const a = await gpsPost(fix(33.6844, 73.0479, { vehicleId: 'ICT-1' }));
  assert.strictEqual(a.status, 201, a.error); assert.strictEqual(a.data.source, 'hardware');
  const b = await gpsPost(fix(33.70, 73.06, { speed: 0 }, 'SIM-GPS-002'), ctx.simKey);
  assert.strictEqual(b.data.source, 'simulated');
  const fleet = (await call('/tracking/vehicles')).data;
  assert.deepStrictEqual(fleet.map((v) => [v.reg_number, v.source, v.status]), [['ICT-1', 'hardware', 'moving'], ['ICT-2', 'simulated', 'stopped']]);
  await wait(100);
  assert.strictEqual(new Set(seen('vehicle:location').map((p) => p.id)).size, 2);
  assert.strictEqual((await call(`/vehicles/${ctx.v1}/positions`)).data.total, 1);
  assert.strictEqual((await call(`/vehicles/${ctx.v1}/simulate-location`, { method: 'POST' })).status, 409, 'no fake positions over hardware');
  const noFix = await gpsPost({ deviceId: 'GPS-VEHICLE-001', fix: false, satellites: 2 });
  assert.strictEqual(noFix.status, 201);
  const v1 = (await call('/tracking/vehicles')).data[0];
  assert.strictEqual(v1.fix_status, 'no_fix'); assert.strictEqual(v1.lat, 33.6844, 'last known position kept');
});

test('10: route progress and GPS-measured distance follow the driver', async () => {
  const bcrypt = require('bcryptjs');
  await call('/employees', { method: 'POST', body: { full_name: 'Ali Driver', email: 'ali@test.pk', password: 'Passw0rd!x', employee_code: 'E1', vehicle_id: ctx.v1 } });
  const login = await call('/auth/login', { method: 'POST', token: null, body: { email: 'ali@test.pk', password: 'Passw0rd!x' } });
  assert.strictEqual(login.status, 200, `${login.error} ${typeof bcrypt}`);
  const driver = login.data.token;
  const emp = await M.Employee.findOne({ employee_code: 'E1' }).lean();
  const bin2 = await call('/bins', { method: 'POST', body: { bin_code: 'B-2', name: 'Second', latitude: 33.73, longitude: 73.08 } });
  const route = await M.Route.create({ name: 'R1', vehicle_id: ctx.v1, employee_id: emp._id, status: 'assigned', total_distance_km: 9, stops: [{ bin_id: ctx.binId, stop_order: 1 }, { bin_id: bin2.data.bin.id, stop_order: 2 }] });
  assert.strictEqual((await call(`/routes/${route.id}/start`, { method: 'POST', token: driver })).status, 200);
  const t0 = Date.now() + 1000;
  for (const [i, lat] of [33.690, 33.695, 33.700, 33.70001].entries()) {   // ~0.56 km steps, then 1 m of jitter
    const r = await gpsPost(fix(lat, 73.05, { timestamp: new Date(t0 + i * 30000).toISOString() }));
    assert.strictEqual(r.status, 201, r.error);
  }
  await gpsPost(fix(33.700, 73.05, { timestamp: new Date(t0 + 60000).toISOString() }));  // retried upload: not counted twice
  let t = (await call(`/tracking/routes/${route.id}`, { token: driver })).data;
  assert.ok(t.actual_distance_km > 1.05 && t.actual_distance_km < 1.2, `measured ${t.actual_distance_km}`);
  assert.strictEqual(t.gps_points, 3); assert.strictEqual(t.path.length, 4); assert.deepStrictEqual(t.sources, ['hardware']);
  assert.strictEqual(t.remaining.method, 'straight-line-estimate');
  assert.strictEqual(t.progress.percent, 0);
  for (const [i, stop] of route.stops.entries()) {
    const r = await call(`/routes/${route.id}/stops/${stop.id}`, { method: 'PUT', token: driver, body: { status: i ? 'failed' : 'collected', notes: 'x' } });
    assert.strictEqual(r.status, 200, r.error);
  }
  t = (await call(`/tracking/routes/${route.id}`)).data;
  assert.strictEqual(t.status, 'completed'); assert.strictEqual(t.progress.percent, 100); assert.strictEqual(t.remaining, null);
  assert.ok(await M.Alert.exists({ type: 'route_problem' }));
  await wait(100);
  assert.ok(seen('route:updated').some((p) => p.status === 'completed'));
  assert.strictEqual((await call('/vehicles', { token: driver })).data.length, 1, 'driver sees only their own vehicle');
});

test('7+11: silent devices go offline and alert e-mails are sent', async () => {
  const full = await call('/iot/sensor-data', { method: 'POST', key: ctx.binKey, body: { deviceId: 'BIN-001', distance: 3 } });
  assert.strictEqual(full.data.status, 'critical');
  await M.Sensor.updateMany({}, { last_seen_at: new Date(Date.now() - 3600_000) });
  await M.Bin.updateMany({}, { last_reading_at: new Date(Date.now() - 3600_000) });
  await M.Vehicle.updateMany({}, { last_location_at: new Date(Date.now() - 3600_000), last_seen_at: new Date(Date.now() - 3600_000) });
  await jobs.checkDevices(); await jobs.checkOffline(); await wait(1500);
  assert.ok(await M.Alert.exists({ type: 'gps_offline' })); assert.ok(await M.Alert.exists({ type: 'sensor_offline' }));
  assert.ok(seen('device:offline').length >= 2 && seen('alert:created').length);
  const text = mail.mails.join('\n').replace(/=\n/g, '');
  for (const needle of ['Bin ID: B-1', 'Vehicle ID: ICT-1', 'Garbage level: 97%', 'Recommended action', 'Current location', 'gps_offline']) assert.ok(text.includes(needle), `e-mail should mention ${needle}`);
  assert.ok(await M.Notification.exists({ channel: 'email', status: 'sent' }));
  assert.ok(await M.Notification.exists({ channel: 'sms', status: 'skipped' }), 'SMS is never reported as sent without a provider');
  assert.strictEqual((await call('/tracking/vehicles')).data[0].status, 'offline');
});

test('9: rotating or disabling a key takes effect immediately; history is kept', async () => {
  const rot = await call(`/sensors/${ctx.gpsId}/rotate-key`, { method: 'POST' });
  assert.strictEqual((await gpsPost(fix(33.69, 73.05))).status, 401, 'old key');
  assert.strictEqual((await gpsPost(fix(33.69, 73.05), rot.data.device_api_key)).status, 201);
  assert.strictEqual((await call(`/sensors/${ctx.gpsId}`, { method: 'PUT', body: { is_active: false } })).status, 200);
  assert.strictEqual((await gpsPost(fix(33.691, 73.05), rot.data.device_api_key)).status, 401);
  const d = (await call(`/sensors/${ctx.gpsId}`)).data;
  for (const e of ['registered', 'online', 'rejected_reading', 'offline', 'key_rotated', 'disabled']) assert.ok(d.events.some((x) => x.event === e), e);
  assert.strictEqual(JSON.stringify(d).includes('api_key_hash'), false);
});

test('Socket.IO only delivers events the user is permitted to see', async () => {
  const u = await M.User.create({ email: 'v@test.pk', password_hash: 'x', role: 'viewer', full_name: 'Reports Only', permissions: ['reports.view'] });
  const s = connectSocket(base, { auth: { token: require('../middleware/auth').signToken({ id: u._id, role: 'viewer' }) }, transports: ['websocket'] });
  const got = []; s.onAny((n) => got.push(n));
  await new Promise((r) => s.on('connect', r));
  sockets.broadcast('vehicle:update', { id: '1' }); sockets.broadcast('bin:update', { id: '1' }); sockets.emit('admins', 'alert:new', {});
  await wait(200); s.close();
  assert.deepStrictEqual(got, []);
});

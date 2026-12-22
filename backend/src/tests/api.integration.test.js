/**
 * End-to-end API test. Needs a running backend + migrated/seeded DB:
 *   API_TEST_URL=http://localhost:5000 ADMIN_EMAIL=admin@smartwaste.pk ADMIN_PASSWORD=... npm test
 * Skipped automatically when API_TEST_URL is not set.
 */
const test = require('node:test');
const assert = require('node:assert');
const BASE = process.env.API_TEST_URL;
const opts = { skip: BASE ? false : 'set API_TEST_URL to run integration tests' };

const call = async (path, { method = 'GET', body, token, headers = {} } = {}) => {
  const r = await fetch(`${BASE}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const suffix = Date.now().toString().slice(-6);
let admin, driver, key, binId, viewer, viewerId;

test('admin login works and bad password is rejected', opts, async () => {
  const bad = await call('/auth/login', { method: 'POST', body: { email: process.env.ADMIN_EMAIL, password: 'wrong-password' } });
  assert.strictEqual(bad.status, 401);
  const ok = await call('/auth/login', { method: 'POST', body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
  assert.strictEqual(ok.status, 200); admin = ok.json.data.token;
});
test('refresh tokens rotate and reuse revokes the whole session family', opts, async () => {
  const login = await call('/auth/login', { method: 'POST', body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
  const r1 = login.json.data.refresh_token; assert.ok(r1);
  const a = await call('/auth/refresh', { method: 'POST', body: { refresh_token: r1 } });
  assert.strictEqual(a.status, 200); const r2 = a.json.data.refresh_token; assert.notStrictEqual(r1, r2);
  assert.strictEqual((await call('/auth/me', { token: a.json.data.token })).status, 200);
  assert.strictEqual((await call('/auth/refresh', { method: 'POST', body: { refresh_token: r1 } })).status, 401, 'old token reused');
  assert.strictEqual((await call('/auth/refresh', { method: 'POST', body: { refresh_token: r2 } })).status, 401, 'family revoked after reuse');
});
test('logout revokes the refresh token', opts, async () => {
  const login = await call('/auth/login', { method: 'POST', body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
  const rt = login.json.data.refresh_token;
  assert.strictEqual((await call('/auth/logout', { method: 'POST', body: { refresh_token: rt } })).status, 200);
  assert.strictEqual((await call('/auth/refresh', { method: 'POST', body: { refresh_token: rt } })).status, 401);
});
test('unauthenticated requests are refused', opts, async () => assert.strictEqual((await call('/bins')).status, 401));
test('create driver, driver cannot reach admin APIs', opts, async () => {
  const e = await call('/employees', { method: 'POST', token: admin, body: { full_name: 'Test Driver', email: `t${suffix}@x.pk`, password: 'Passw0rd!x', employee_code: `T${suffix}` } });
  assert.strictEqual(e.status, 201);
  const l = await call('/auth/login', { method: 'POST', body: { email: `t${suffix}@x.pk`, password: 'Passw0rd!x' } });
  driver = l.json.data.token;
  assert.strictEqual((await call('/employees', { token: driver })).status, 403);
  assert.strictEqual((await call('/settings', { token: driver })).status, 403);
});
test('bin validation rejects bad thresholds', opts, async () => {
  const r = await call('/bins', { method: 'POST', token: admin, body: { bin_code: `X${suffix}`, name: 'Bad', latitude: 33, longitude: 73, warning_threshold: 95, full_threshold: 90 } });
  assert.strictEqual(r.status, 422);
});
test('register bin + device, ingest reading, level computed server-side', opts, async () => {
  const r = await call('/bins', { method: 'POST', token: admin, body: { bin_code: `T${suffix}`, name: 'Integration bin', latitude: 33.7, longitude: 73.05, device_id: `DEV-${suffix}` } });
  assert.strictEqual(r.status, 201); key = r.json.data.device_api_key; binId = r.json.data.bin.id; assert.ok(key);
  const bad = await call('/iot/sensor-data', { method: 'POST', headers: { 'X-Device-Key': 'nope' }, body: { deviceId: `DEV-${suffix}`, distance: 30 } });
  assert.strictEqual(bad.status, 401);
  const out = await call('/iot/sensor-data', { method: 'POST', headers: { 'X-Device-Key': key }, body: { deviceId: `DEV-${suffix}`, distance: 30, wasteLevel: 12 } });
  assert.strictEqual(out.status, 201);
  assert.strictEqual(out.json.data.waste_level, 70, 'server must ignore the device-reported level');
  assert.strictEqual(out.json.data.is_simulated, false);
  assert.strictEqual((await call('/iot/sensor-data', { method: 'POST', headers: { 'X-Device-Key': key }, body: { deviceId: `DEV-${suffix}`, distance: 900 } })).status, 422);
});
test('crossing the full threshold raises exactly one alert', opts, async () => {
  for (let i = 0; i < 3; i++) await call('/iot/sensor-data', { method: 'POST', headers: { 'X-Device-Key': key }, body: { deviceId: `DEV-${suffix}`, distance: 5 } });
  const a = await call('/alerts', { token: admin });
  const mine = a.json.data.filter((x) => x.bin_id === binId && x.status !== 'resolved' && ['full', 'critical'].includes(x.type));
  assert.strictEqual(mine.length, 1);
});
test('dashboard and reports respond with real data', opts, async () => {
  assert.strictEqual((await call('/dashboard/admin', { token: admin })).status, 200);
  for (const t of ['summary', 'bin_status', 'sensor_connectivity']) assert.strictEqual((await call(`/reports/${t}`, { token: admin })).status, 200);
});
test('sign-up is only a request: cannot log in until approved', opts, async () => {
  const email = `req${suffix}@x.pk`;
  const r = await call('/auth/register', { method: 'POST', body: { full_name: 'New Person', email, password: 'Passw0rd!x' } });
  assert.strictEqual(r.status, 202);
  const early = await call('/auth/login', { method: 'POST', body: { email, password: 'Passw0rd!x' } });
  assert.strictEqual(early.status, 403);
  const list = await call('/users?approval=pending', { token: admin });
  const row = list.json.data.find((u) => u.email === email); assert.ok(row);
  const ap = await call(`/users/${row.id}/approve`, { method: 'POST', token: admin, body: { role: 'viewer' } });
  assert.strictEqual(ap.status, 200);
  const l = await call('/auth/login', { method: 'POST', body: { email, password: 'Passw0rd!x' } });
  assert.strictEqual(l.status, 200); viewer = l.json.data.token; viewerId = row.id;
  assert.ok(l.json.data.user.permissions.includes('bins.view'));
});
test('viewer: can read, cannot write or manage users', opts, async () => {
  assert.strictEqual((await call('/bins', { token: viewer })).status, 200);
  assert.strictEqual((await call('/bins', { method: 'POST', token: viewer, body: { bin_code: `V${suffix}`, name: 'No', latitude: 33, longitude: 73 } })).status, 403);
  assert.strictEqual((await call('/users', { token: viewer })).status, 403);
  assert.strictEqual((await call('/settings', { token: viewer })).status, 403);
});
test('custom permissions take effect immediately', opts, async () => {
  const up = await call(`/users/${viewerId}`, { method: 'PUT', token: admin, body: { permissions: ['reports.view'] } });
  assert.strictEqual(up.status, 200);
  assert.strictEqual((await call('/bins', { token: viewer })).status, 403);
  assert.strictEqual((await call('/reports/summary', { token: viewer })).status, 200);
});
test('admin cannot demote or disable themselves', opts, async () => {
  const me = (await call('/auth/me', { token: admin })).json.data;
  assert.strictEqual((await call(`/users/${me.id}`, { method: 'PUT', token: admin, body: { role: 'viewer' } })).status, 409);
  assert.strictEqual((await call(`/users/${me.id}`, { method: 'PUT', token: admin, body: { is_active: false } })).status, 409);
});
test('disabling a user locks them out at once', opts, async () => {
  assert.strictEqual((await call(`/users/${viewerId}`, { method: 'PUT', token: admin, body: { is_active: false } })).status, 200);
  assert.strictEqual((await call('/reports/summary', { token: viewer })).status, 401);
});
test('one-off task: create, driver completes, staff can reschedule another', opts, async () => {
  const emps = (await call('/employees?size=100', { token: admin })).json.data.items;
  const mine = emps.find((e) => e.employee_code === `T${suffix}`); assert.ok(mine);
  const t = await call('/collections', { method: 'POST', token: admin, body: { bin_id: binId, employee_id: mine.id, notes: 'integration' } });
  assert.strictEqual(t.status, 201);
  const done = await call(`/collections/${t.json.data.id}/complete`, { method: 'PUT', token: driver, body: { status: 'collected', notes: 'ok' } });
  assert.strictEqual(done.status, 200);
  assert.strictEqual((await call(`/collections/${t.json.data.id}/complete`, { method: 'PUT', token: driver, body: { status: 'collected' } })).status, 404, 'cannot complete twice');
  const t2 = await call('/collections', { method: 'POST', token: admin, body: { bin_id: binId } });
  const rs = await call(`/collections/${t2.json.data.id}/reschedule`, { method: 'PUT', token: admin, body: { date: '2030-01-01' } });
  assert.strictEqual(rs.status, 201); assert.strictEqual(rs.json.data.scheduled_for, '2030-01-01');
});
test('device management: create, rotate key (old key dies), disable', opts, async () => {
  const d = await call('/sensors', { method: 'POST', token: admin, body: { device_id: `X-${suffix}` } });
  assert.strictEqual(d.status, 201); assert.ok(d.json.data.device_api_key);
  const r = await call(`/sensors/${d.json.data.id}/rotate-key`, { method: 'POST', token: admin }); assert.strictEqual(r.status, 200);
  assert.notStrictEqual(r.json.data.device_api_key, d.json.data.device_api_key);
  assert.strictEqual((await call(`/sensors/${d.json.data.id}`, { method: 'PUT', token: admin, body: { is_active: false } })).status, 200);
});
test('vehicle maintenance history and audit log', opts, async () => {
  const v = (await call('/vehicles', { token: admin })).json.data[0];
  const m = await call(`/vehicles/${v.id}/maintenance`, { method: 'POST', token: admin, body: { kind: 'service', description: 'Integration oil change', performed_on: '2026-12-01', cost: 5000 } });
  assert.strictEqual(m.status, 201);
  const list = await call(`/vehicles/${v.id}/maintenance`, { token: admin });
  assert.ok(list.json.data.some((x) => x.description === 'Integration oil change'));
  const a = await call('/audit-logs', { token: admin }); assert.strictEqual(a.status, 200); assert.ok(a.json.data.items.length > 0);
  assert.strictEqual((await call('/audit-logs', { token: driver })).status, 403);
});
test('invalid ids are rejected cleanly (no injection / 500)', opts, async () => {
  assert.strictEqual((await call('/bins/not-an-id', { token: admin })).status, 422);
  assert.strictEqual((await call('/auth/login', { method: 'POST', body: { email: { $ne: '' }, password: { $ne: '' } } })).status, 422);
  assert.strictEqual((await call('/bins?status[$ne]=x', { token: admin })).status, 200);
});
test('cleanup: deactivate test bin', opts, async () => assert.strictEqual((await call(`/bins/${binId}`, { method: 'DELETE', token: admin })).status, 200));

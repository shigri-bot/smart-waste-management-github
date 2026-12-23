#!/usr/bin/env node
/**
 * Smoke test for controller code paths WITHOUT MongoDB or npm packages: models are replaced by a fake that returns
 * empty results / a generic document, then every exported handler is invoked. It cannot prove queries are correct,
 * but it catches ReferenceErrors, TypeErrors and bad property access (anything that is not a deliberate HttpError).
 *   node scripts/smoke-controllers.js
 */
const Module = require('module');
const path = require('path');
const oid = (n = 'a') => ({ _bsontype: 'ObjectId', toString: () => n.repeat(24).slice(0, 24), toJSON: () => n.repeat(24).slice(0, 24) });
const ID = oid();

const generic = () => {
  const stops = [{ _id: oid('b'), bin_id: oid('c'), stop_order: 1, status: 'pending', leg_distance_km: 1 }];
  stops.id = () => stops[0];
  return { _id: oid('d'), user_id: oid('e'), employee_id: oid('f'), vehicle_id: oid('1'), bin_id: oid('2'), route_id: null, route_stop_id: null, status: 'pending', role: 'viewer',
    approval_status: 'pending', is_active: true, permissions: [], email: 'a@b.c', full_name: 'X Y', phone: '+92', password_hash: '$2a$10$x', reg_number: 'R', bin_code: 'B', name: 'Bin',
    latitude: 33.7, longitude: 73.0, capacity_liters: 240, waste_level: 80, empty_distance_cm: 100, full_distance_cm: 0, warning_threshold: 75, full_threshold: 90, critical_threshold: 95,
    created_at: new Date(), recorded_at: new Date(), stops, horizons: [{ hours: 1, level: 80 }], hours_until_full: 2, current_level: 70, method: 'baseline', confidence: 'low',
    shift: 'morning', employee_code: 'E1', kind: 'service', start_time: '08:00', end_time: '12:00', label: 'M', collection_date: '2026-12-09', device_id: 'BIN-1', is_simulated: false, api_key_hash: 'h',
    save: async () => {}, toObject() { const { save, toObject, ...plain } = this; return plain; } };
};
class Chain {
  constructor(v) { this.v = v; }
  sort() { return this; } limit() { return this; } skip() { return this; } select() { return this; } lean() { return this; } populate() { return this; }
  then(a, b) { return Promise.resolve(typeof this.v === 'function' ? this.v() : this.v).then(a, b); }
  catch(f) { return this.then(undefined, f); }
}
let mode = 'doc';
const fakeModel = () => new Proxy(function () {}, {
  get: (_t, k) => {
    if (k === 'schema') return { index() {} };
    if (['find', 'aggregate', 'insertMany'].includes(k)) return () => new Chain([]);
    if (['findOne', 'findById', 'findOneAndUpdate', 'findByIdAndUpdate', 'findOneAndDelete', 'findByIdAndDelete'].includes(k)) return () => new Chain(() => (mode === 'doc' ? generic() : null));
    if (['countDocuments', 'exists'].includes(k)) return () => new Chain(() => (k === 'exists' ? (mode === 'doc' ? { _id: ID } : null) : 0));
    if (k === 'create') return async (d) => ({ ...generic(), ...(d || {}) });
    return () => new Chain({ modifiedCount: 0, deletedCount: 0 });
  },
});
const NAMES = ['User', 'Admin', 'Vehicle', 'Employee', 'Bin', 'Sensor', 'SensorReading', 'AiPrediction', 'TimeSlot', 'Route', 'Schedule', 'WasteCollection', 'Alert', 'Notification', 'Report', 'Setting', 'AuditLog', 'MaintenanceLog', 'RefreshToken', 'VehiclePosition', 'DeviceEvent', 'DeviceTelemetry'];
const fakeModels = Object.fromEntries(NAMES.map((n) => [n, fakeModel()]));
const stubs = {
  mongoose: { Types: { ObjectId: class {} }, set() {}, connect: async () => {}, Schema: class {} },
  dotenv: { config() {} }, 'socket.io': { Server: class { use() {} on() {} } },
  jsonwebtoken: { sign: () => 'tok', verify: () => ({ sub: ID.toString(), role: 'admin' }) },
  bcryptjs: { hash: async () => 'h', hashSync: () => 'h', compare: async () => true },
  nodemailer: {}, twilio: () => ({}), mqtt: {}, 'express-rate-limit': () => () => {}, zod: null,
};
const orig = Module._load;
Module._load = function (req, parent, ...rest) {
  if (/(^|\/)models$/.test(req) || /models\/index(\.js)?$/.test(req)) return { ...fakeModels, models: fakeModels, mongoose: stubs.mongoose };
  if (req in stubs && stubs[req]) return stubs[req];
  return orig.call(this, req, parent, ...rest);
};
process.env.MONGODB_URI = 'x'; process.env.JWT_SECRET = 'x'.repeat(40);
global.fetch = async () => { throw new Error('fetch failed'); }; // AI service "down"

const root = path.join(__dirname, '../src');
const files = ['auth', 'bins', 'people', 'ops', 'dashboard', 'reports', 'users', 'tracking'].map((n) => require(path.join(root, `controllers/${n}.controller.js`)));
const crypto = require(path.join(root, 'utils/crypto'));
const body = { email: 'a@b.c', password: 'Passw0rd!', currentPassword: 'x', newPassword: 'Passw0rd!2', refresh_token: 'r'.repeat(30), token: 't'.repeat(30), full_name: 'N N', phone: '+92', role: 'viewer', permissions: ['bins.view'],
  is_active: true, status: 'collected', notes: 'n', date: '2026-12-20', bin_id: 'a'.repeat(24), employee_id: 'b'.repeat(24), vehicle_id: 'c'.repeat(24), device_id: 'D-1', distance: 30, timestamp: new Date().toISOString(),
  bin_code: 'B1', name: 'N', latitude: 33, longitude: 73, employee_code: 'E9', reg_number: 'R9', vehicle_type: 'T', capacity_liters: 100, shift: 'morning', collection_date: '2026-12-20', label: 'L', start_time: '08:00', end_time: '12:00',
  issue: 'damaged', kind: 'service', description: 'abc', performed_on: '2026-12-01', include_simulated: false, min_level: 70, device_type: 'bin_sensor', set_status: 'maintenance', is_simulated: false, message: 'm', address: 'a', scheduled_for: '2026-12-20' };
let bad = 0, total = 0;
(async () => {
  for (const m of ['doc', 'null']) {
    mode = m;
    for (const [fi, mod] of files.entries()) for (const [name, fn] of Object.entries(mod)) {
      if (typeof fn !== 'function') continue;
      total++;
      for (const role of ['admin', 'employee']) {
        const req = { user: { id: ID.toString(), role, full_name: 'U', permissions: role === 'admin' ? ['*'] : [], employee_id: role === 'employee' ? 'f'.repeat(24) : null },
          body: { ...body }, query: {}, params: { id: ID.toString(), stopId: 'b'.repeat(24), binId: ID.toString(), type: 'summary' }, headers: {}, sensor: { ...generic(), bin_id: oid('2') } };
        const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json() { return this; } };
        let err = null;
        try { await new Promise((resolve) => { const r = fn(req, res, (e) => { err = e; resolve(); }); Promise.resolve(r).then(resolve, (e) => { err = e; resolve(); }); }); } catch (e) { err = e; }
        if (err && err.status !== 502 && err.status !== 503 && (!err.status || err.status >= 500 || ['TypeError', 'ReferenceError', 'SyntaxError'].includes(err.name))) {
          bad++; console.log(`FAIL [${m}/${role}] ${path.basename(Object.keys(require.cache).find((k) => k.includes('controllers') && require.cache[k].exports === mod) || '')}.${name}: ${err.name}: ${err.message}\n     ${(err.stack || '').split('\n')[1]?.trim()}`);
        }
      }
    }
  }
  // services and background jobs
  const S = (n) => require(path.join(root, n));
  const calls = [
    ['binService.ingestReading', () => S('services/binService').ingestReading({ ...generic(), bin_id: oid('2') }, { distance: 30, timestamp: new Date().toISOString() })],
    ['alertService.evaluateBin(critical)', () => S('services/alertService').evaluateBin(generic(), 'critical', 97)],
    ['alertService.evaluateBin(normal)', () => S('services/alertService').evaluateBin(generic(), 'normal', 30)],
    ['alertService.raise', () => S('services/alertService').raise({ type: 'bin_issue', binId: oid('2'), message: 'm' })],
    ['notifyService.dispatchAlert', () => S('services/notifyService').dispatchAlert(generic(), generic())],
    ['routeService.generate', () => S('services/routeService').generate({ userId: 'u' })],
    ['routeService.hydrate', () => S('services/routeService').hydrate([generic()])],
    ['predictionService.refreshAll', () => S('services/predictionService').refreshAll()],
    ['predictionService.latestPerBin', () => S('services/predictionService').latestPerBin()],
    ['sessionService.issue', () => S('services/sessionService').issue(generic(), 'ua')],
    ['jobs.checkOffline', () => S('jobs').checkOffline()],
    ['jobs.checkDevices', () => S('jobs').checkDevices()],
    ['jobs.checkRoutes', () => S('jobs').checkRoutes()],
    ['jobs.checkMaintenance', () => S('jobs').checkMaintenance()],
    ['jobs.checkOverdue', () => S('jobs').checkOverdue()],
    ['jobs.autoRetrain', () => S('jobs').autoRetrain()],
  ];
  for (const m of ['doc', 'null']) {
    mode = m;
    for (const [name, fn] of calls) {
      total++;
      try { await fn(); } catch (err) {
        if (err.status !== 502 && err.status !== 503 && (!err.status || err.status >= 500 || ['TypeError', 'ReferenceError', 'SyntaxError'].includes(err.name))) { bad++; console.log(`FAIL [${m}] ${name}: ${err.name}: ${err.message}\n     ${(err.stack || '').split('\n')[1]?.trim()}`); }
      }
    }
  }
  console.log(`\n${total} handler/service invocations (controllers x 2 roles, services, jobs; x 2 data modes) exercised; ${bad} unexpected error(s).`);
  process.exit(bad ? 1 : 0);
})();

const test = require('node:test');
const assert = require('node:assert');
const { levelFromDistance, statusFromLevel } = require('../utils/level');
const { haversine } = require('../utils/geo');
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost/x'; process.env.JWT_SECRET = 'x';
const { plan } = require('../utils/planner');
const v = require('../validators');

test('spec example: empty 100cm, surface 30cm -> 70%', () => assert.strictEqual(levelFromDistance(30, 100, 0), 70));
test('level is clamped to 0..100', () => { assert.strictEqual(levelFromDistance(150, 100), 0); assert.strictEqual(levelFromDistance(-5, 100), 100); });
test('calibration with full distance', () => assert.strictEqual(levelFromDistance(15, 100, 10), 94.4));
test('bad calibration throws', () => assert.throws(() => levelFromDistance(10, 10, 10)));
test('status thresholds', () => {
  const bin = { warning_threshold: 75, full_threshold: 90, critical_threshold: 95 };
  const m = [[5, 'low'], [30, 'normal'], [60, 'half'], [80, 'nearly_full'], [92, 'full'], [97, 'critical']];
  m.forEach(([l, s]) => assert.strictEqual(statusFromLevel(l, bin), s));
});
test('haversine ~ Islamabad F-6 to F-7 is a few km', () => {
  const d = haversine({ lat: 33.7294, lng: 73.0931 }, { lat: 33.7215, lng: 73.056 }); assert.ok(d > 3 && d < 5, String(d));
});
test('route planner respects vehicle capacity and visits every bin once', () => {
  const depot = { lat: 33.68, lng: 73.04 };
  const bins = Array.from({ length: 6 }, (_, i) => ({ id: i, lat: 33.68 + i * 0.01, lng: 73.04 + (i % 2) * 0.01, load: 100, priority: 50 + i }));
  const r = plan({ depot, bins, vehicles: [{ id: 1, capacity_liters: 300 }, { id: 2, capacity_liters: 300 }] });
  const visited = r.routes.flatMap((x) => x.stops.map((s) => s.id));
  assert.strictEqual(new Set(visited).size, visited.length);
  r.routes.forEach((x) => assert.ok(x.load <= 300));
  assert.strictEqual(visited.length + r.unassigned.length, 6);
});
test('planner reports bins that do not fit', () => {
  const r = plan({ depot: { lat: 0, lng: 0 }, bins: [{ id: 1, lat: 0.01, lng: 0, load: 500, priority: 1 }], vehicles: [{ id: 1, capacity_liters: 100 }] });
  assert.strictEqual(r.unassigned.length, 1);
});
test('validation rejects out-of-range sensor distance and bad thresholds', () => {
  assert.ok(!v.sensorData.safeParse({ deviceId: 'BIN-001', distance: 900 }).success);
  assert.ok(!v.sensorData.safeParse({ deviceId: 'BIN-001', distance: 1 }).success);
  assert.ok(v.sensorData.safeParse({ deviceId: 'BIN-001', distance: 30, wasteLevel: 70, timestamp: '2026-12-08T10:00:00Z' }).success);
  const base = { bin_code: 'B1', name: 'Test', latitude: 33, longitude: 73 };
  assert.ok(v.bin.safeParse(base).success);
  assert.ok(!v.bin.safeParse({ ...base, warning_threshold: 95, full_threshold: 90 }).success);
});

test('ids must be 24-hex ObjectIds', () => {
  assert.ok(v.id.safeParse('64b7f0c2a1b2c3d4e5f60718').success);
  assert.ok(!v.id.safeParse('42').success);
  assert.ok(!v.id.safeParse("1; db.dropDatabase()").success);
  assert.ok(v.routeAssign.safeParse({ vehicle_id: '64b7f0c2a1b2c3d4e5f60718', employee_id: '64b7f0c2a1b2c3d4e5f60719' }).success);
  assert.ok(!v.routeAssign.safeParse({ vehicle_id: 1, employee_id: 2 }).success);
});
test('collection and maintenance validators', () => {
  assert.ok(v.collReschedule.safeParse({ date: '2026-12-20' }).success);
  assert.ok(!v.collReschedule.safeParse({ date: '20/12/2026' }).success);
  assert.ok(v.maintenance.safeParse({ description: 'Oil change', performed_on: '2026-12-01' }).success);
  assert.ok(!v.maintenance.safeParse({ description: 'x', performed_on: '2026-12-01' }).success);
});

test('device telemetry is optional but range-checked', () => {
  assert.ok(v.sensorData.safeParse({ deviceId: 'BIN-001', distance: 30, rssi: -62, firmware: 'esp32-1.1', uptime: 1200 }).success);
  assert.ok(!v.sensorData.safeParse({ deviceId: 'BIN-001', distance: 30, rssi: 10 }).success);
});

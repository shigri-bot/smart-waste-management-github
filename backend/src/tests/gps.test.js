const test = require('node:test');
const assert = require('node:assert');
const { checkFix, trackStep, vehicleState } = require('../utils/gps');
const { convert } = require('../../../iot/gateway/traccar-bridge');

test('GPS jumps and parked jitter add no distance', () => {
  const at = new Date(), later = new Date(+at + 30000);
  const a = { lat: 33.68, lng: 73.04, at };
  assert.strictEqual(trackStep(a, { lat: 33.68005, lng: 73.04, at: later }).km, 0);
  assert.strictEqual(trackStep(a, { lat: 34.68, lng: 73.04, at: later }).km, 0);
  assert.ok(trackStep(a, { lat: 33.683, lng: 73.04, at: later }).km > 0.3);
});
test('fix validation and vehicle state', () => {
  assert.ok(checkFix({ hdop: 30 }).error);
  assert.ok(checkFix({}).at);
  const s = { gps_offline_seconds: '120', moving_speed_kmh: '3' };
  const now = new Date();
  assert.strictEqual(vehicleState({ last_lat: 1, last_location_at: now, last_speed_kmh: 20 }, s).status, 'moving');
  assert.strictEqual(vehicleState({ last_lat: 1, last_location_at: new Date(0) }, s).status, 'offline');
  assert.strictEqual(vehicleState({ status: 'maintenance' }, s).status, 'maintenance');
});
test('Traccar bridge converts knots and offsets to the API format', () => {
  const out = convert({ device: { uniqueId: '42' }, position: { latitude: 33, longitude: 73, speed: 10, fixTime: '2026-12-22T08:00:00.000+00:00', valid: true, attributes: { sat: 8 } } }, { 42: { deviceId: 'G1', apiKey: 'k' } });
  assert.strictEqual(out.body.speed, 18.5);
  assert.strictEqual(out.body.timestamp, '2026-12-22T08:00:00.000Z');
  assert.strictEqual(convert({ device: { uniqueId: 'nope' }, position: {} }, {}), null);
});

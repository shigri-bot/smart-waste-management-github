const { Bin, Sensor, SensorReading, AiPrediction, Vehicle, DeviceEvent, DeviceTelemetry, AuditLog } = require('../models');
const devices = require('../services/deviceService');
const { hasPermission } = require('../middleware/auth');
const { HttpError, asyncHandler, ok } = require('../utils/errors');
const { randomKey, sha256 } = require('../utils/crypto');
const { getSettings } = require('../utils/settings');
const binService = require('../services/binService');

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const withDevices = async (bins) => {
  const sensors = await Sensor.find({ bin_id: { $in: bins.map((b) => b._id) } }).lean();
  const m = new Map(sensors.map((s) => [String(s.bin_id), s]));
  return bins.map((b) => { const s = m.get(String(b._id)); return { ...b, device_id: s?.device_id || null, sensor_simulated: s ? s.is_simulated : null, sensor_last_seen: s?.last_seen_at || null }; });
};

exports.list = asyncHandler(async (req, res) => {
  const { status, q, active } = req.query;
  const f = {};
  if (status) f.status = String(status);
  if (active !== undefined) f.is_active = active === 'true';
  if (q) { const re = new RegExp(esc(q), 'i'); f.$or = [{ name: re }, { bin_code: re }, { location_text: re }]; }
  const bins = await Bin.find(f).sort({ waste_level: -1, bin_code: 1 }).lean();
  ok(res, await withDevices(bins));
});
exports.get = asyncHandler(async (req, res) => {
  const bin = await Bin.findById(req.params.id).lean();
  if (!bin) throw new HttpError(404, 'Bin not found');
  const pred = await AiPrediction.findOne({ bin_id: bin._id }).sort({ created_at: -1 }).lean();
  ok(res, { ...(await withDevices([bin]))[0], latest_prediction: pred || null });
});
exports.readings = asyncHandler(async (req, res) => {
  const hours = Math.min(Number(req.query.hours) || 24, 24 * 30);
  const rows = await SensorReading.find({ bin_id: req.params.id, recorded_at: { $gt: new Date(Date.now() - hours * 3600_000) } })
    .sort({ recorded_at: 1 }).select('recorded_at waste_level distance_cm is_simulated -_id').lean();
  ok(res, rows);
});

/** Link (or create) an IoT device for a bin. Returns the one-time key for a newly created device. */
async function linkDevice(binId, deviceId) {
  if (!deviceId) return null;
  const ex = await Sensor.findOne({ device_id: deviceId }).lean();
  if (ex) {
    if (ex.device_type === 'gps_tracker') throw new HttpError(409, 'That device is a GPS tracker, not a bin sensor');
    if (ex.bin_id && String(ex.bin_id) !== String(binId)) throw new HttpError(409, 'Device is already linked to another bin');
    await Sensor.updateMany({ bin_id: binId, _id: { $ne: ex._id } }, { $unset: { bin_id: 1 } });
    await Sensor.updateOne({ _id: ex._id }, { bin_id: binId });
    return null;
  }
  const key = randomKey();
  await Sensor.updateMany({ bin_id: binId }, { $unset: { bin_id: 1 } });
  await Sensor.create({ device_id: deviceId, bin_id: binId, api_key_hash: sha256(key) });
  return key; // shown once
}
const FIELDS = ['bin_code', 'name', 'location_text', 'latitude', 'longitude', 'capacity_liters', 'empty_distance_cm', 'full_distance_cm', 'warning_threshold', 'full_threshold', 'critical_threshold'];
const pick = (b) => Object.fromEntries(FIELDS.map((k) => [k, b[k]]));

exports.create = asyncHandler(async (req, res) => {
  const bin = await Bin.create(pick(req.body));
  let key = null;
  try { key = await linkDevice(bin._id, req.body.device_id); } catch (e) { await Bin.deleteOne({ _id: bin._id }); throw e; }
  ok(res, { bin, device_api_key: key }, 201);
});
exports.update = asyncHandler(async (req, res) => {
  const set = pick(req.body);
  if (req.body.is_active !== undefined) set.is_active = req.body.is_active;
  const bin = await Bin.findByIdAndUpdate(req.params.id, set, { new: true, runValidators: true }).lean();
  if (!bin) throw new HttpError(404, 'Bin not found');
  const key = await linkDevice(bin._id, req.body.device_id);
  ok(res, { bin, device_api_key: key });
});
// Soft delete keeps sensor history and collection records intact.
exports.deactivate = asyncHandler(async (req, res) => {
  const r = await Bin.findByIdAndUpdate(req.params.id, { is_active: false });
  if (!r) throw new HttpError(404, 'Bin not found');
  ok(res, { message: 'Bin deactivated' });
});
exports.rotateKey = asyncHandler(async (req, res) => {
  const key = randomKey();
  const s = await Sensor.findOneAndUpdate({ bin_id: req.params.id }, { api_key_hash: sha256(key) });
  if (!s) throw new HttpError(404, 'This bin has no linked device');
  await devices.logEvent(s._id, 'key_rotated', `by ${req.user.full_name}`);
  ok(res, { device_id: s.device_id, device_api_key: key });
});

// ---- IoT ingest (device authenticated) ----
exports.ingest = asyncHandler(async (req, res) => ok(res, await binService.ingestReading(req.sensor, req.body), 201));

// ---- device management (bin sensors and GPS trackers) ----
const typeOf = (s) => s.device_type || 'bin_sensor';
const AREA = { bin_sensor: 'bins', gps_tracker: 'vehicles' };
const mustManage = (req, type) => { if (!hasPermission(req.user, `${AREA[type]}.manage`)) throw new HttpError(403, `Your account does not have permission (${AREA[type]}.manage)`); };
const mustView = (req, type) => { if (!hasPermission(req.user, `${AREA[type]}.view`)) throw new HttpError(403, `Your account does not have permission (${AREA[type]}.view)`); };

async function deviceView(list) {
  const s = await getSettings();
  const bins = new Map((await Bin.find({ _id: { $in: list.map((x) => x.bin_id).filter(Boolean) } }).select('bin_code name').lean()).map((b) => [String(b._id), b]));
  const vehs = new Map((await Vehicle.find({ _id: { $in: list.map((x) => x.vehicle_id).filter(Boolean) } }).select('reg_number').lean()).map((v) => [String(v._id), v]));
  return list.map((x) => {
    const limit = typeOf(x) === 'gps_tracker' ? Number(s.gps_offline_seconds) * 1000 : Number(s.offline_minutes) * 60_000;
    return { id: x._id, device_id: x.device_id, device_type: typeOf(x), is_simulated: x.is_simulated, is_active: x.is_active, last_seen_at: x.last_seen_at || null,
      rssi: x.last_rssi ?? null, firmware: x.firmware || null, uptime_s: x.last_uptime_s ?? null, battery_pct: x.last_battery_pct ?? null, temperature_c: x.last_temperature_c ?? null,
      bin_id: x.bin_id || null, bin_code: bins.get(String(x.bin_id))?.bin_code || null, bin_name: bins.get(String(x.bin_id))?.name || null,
      vehicle_id: x.vehicle_id || null, reg_number: vehs.get(String(x.vehicle_id))?.reg_number || null,
      stale: !x.last_seen_at || Date.now() - new Date(x.last_seen_at).getTime() > limit };
  });
}
exports.sensors = asyncHandler(async (req, res) => {
  const list = await Sensor.find().sort({ device_id: 1 }).lean();
  ok(res, await deviceView(list.filter((x) => hasPermission(req.user, `${AREA[typeOf(x)]}.view`))));
});
exports.sensorGet = asyncHandler(async (req, res) => {
  const x = await Sensor.findById(req.params.id).lean();
  if (!x) throw new HttpError(404, 'Device not found');
  mustView(req, typeOf(x));
  const [events, telemetry] = await Promise.all([
    DeviceEvent.find({ sensor_id: x._id }).sort({ at: -1 }).limit(50).lean(),
    DeviceTelemetry.find({ sensor_id: x._id }).sort({ at: -1 }).limit(100).lean(),
  ]);
  ok(res, { ...(await deviceView([x]))[0], events, telemetry });
});

/** Validate a bin/vehicle assignment for a device type; returns the fields to $set and $unset. */
async function assignment(type, body, selfId) {
  const set = {}, unset = {};
  for (const [field, forType, Model, label] of [['bin_id', 'bin_sensor', Bin, 'bin'], ['vehicle_id', 'gps_tracker', Vehicle, 'vehicle']]) {
    const value = body[field];
    if (value === undefined) continue;
    if (!value) { unset[field] = 1; continue; }
    if (type !== forType) throw new HttpError(422, `A ${type.replace('_', ' ')} cannot be assigned to a ${label}`);
    if (!(await Model.exists({ _id: value }))) throw new HttpError(404, `That ${label} does not exist`);
    if (await Sensor.exists({ [field]: value, ...(selfId ? { _id: { $ne: selfId } } : {}) })) throw new HttpError(409, `That ${label} already has a device`);
    set[field] = value;
  }
  return { set, unset };
}
exports.sensorCreate = asyncHandler(async (req, res) => {
  const { device_id, device_type, is_simulated } = req.body;
  mustManage(req, device_type);
  const { set } = await assignment(device_type, req.body);
  const key = randomKey();
  const s = await Sensor.create({ device_id, device_type, ...set, api_key_hash: sha256(key), is_simulated: !!is_simulated });
  await devices.logEvent(s._id, 'registered', `by ${req.user.full_name}`);
  await AuditLog.create({ user_id: req.user.id, action: 'device.create', entity: 'device', entity_id: String(s._id), detail: { device_id, device_type } });
  ok(res, { id: s._id, device_id, device_type, device_api_key: key }, 201);
});
exports.sensorUpdate = asyncHandler(async (req, res) => {
  const x = await Sensor.findById(req.params.id).lean();
  if (!x) throw new HttpError(404, 'Device not found');
  mustManage(req, typeOf(x));
  const { set, unset } = await assignment(typeOf(x), req.body, x._id);
  if (req.body.is_active !== undefined) { set.is_active = req.body.is_active; if (!req.body.is_active) set.online = false; }
  await Sensor.updateOne({ _id: x._id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  const what = req.body.is_active === false ? 'disabled' : req.body.is_active === true ? 'enabled' : 'reassigned';
  await devices.logEvent(x._id, what, `by ${req.user.full_name}`);
  await AuditLog.create({ user_id: req.user.id, action: `device.${what}`, entity: 'device', entity_id: String(x._id) });
  ok(res, { id: x._id, is_active: req.body.is_active ?? x.is_active });
});
exports.sensorRotate = asyncHandler(async (req, res) => {
  const x = await Sensor.findById(req.params.id).lean();
  if (!x) throw new HttpError(404, 'Device not found');
  mustManage(req, typeOf(x));
  const key = randomKey();
  await Sensor.updateOne({ _id: x._id }, { api_key_hash: sha256(key) });
  await devices.logEvent(x._id, 'key_rotated', `by ${req.user.full_name}`);
  await AuditLog.create({ user_id: req.user.id, action: 'device.key_rotated', entity: 'device', entity_id: String(x._id) });
  ok(res, { device_id: x.device_id, device_api_key: key });
});

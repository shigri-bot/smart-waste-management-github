const { Bin, Sensor, SensorReading, AiPrediction } = require('../models');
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
  ok(res, { device_id: s.device_id, device_api_key: key });
});

// ---- IoT ingest (device authenticated) ----
exports.ingest = asyncHandler(async (req, res) => ok(res, await binService.ingestReading(req.sensor, req.body), 201));

// ---- device management ----
exports.sensors = asyncHandler(async (_req, res) => {
  const s = await getSettings();
  const cutoff = Date.now() - Number(s.offline_minutes) * 60_000;
  const list = await Sensor.find().sort({ device_id: 1 }).lean();
  const bins = await Bin.find({ _id: { $in: list.map((x) => x.bin_id).filter(Boolean) } }).select('bin_code name').lean();
  const bm = new Map(bins.map((b) => [String(b._id), b]));
  ok(res, list.map((x) => ({ id: x._id, device_id: x.device_id, is_simulated: x.is_simulated, is_active: x.is_active, last_seen_at: x.last_seen_at || null, rssi: x.last_rssi ?? null, firmware: x.firmware || null, uptime_s: x.last_uptime_s ?? null,
    bin_id: x.bin_id || null, bin_code: bm.get(String(x.bin_id))?.bin_code || null, bin_name: bm.get(String(x.bin_id))?.name || null,
    stale: !x.last_seen_at || new Date(x.last_seen_at).getTime() < cutoff })));
});
exports.sensorCreate = asyncHandler(async (req, res) => {
  const { device_id, bin_id, is_simulated } = req.body;
  if (bin_id && !(await Bin.exists({ _id: bin_id }))) throw new HttpError(404, 'Bin not found');
  if (bin_id && (await Sensor.exists({ bin_id }))) throw new HttpError(409, 'That bin already has a device');
  const key = randomKey();
  const s = await Sensor.create({ device_id, bin_id: bin_id || undefined, api_key_hash: sha256(key), is_simulated: !!is_simulated });
  ok(res, { id: s._id, device_id, device_api_key: key }, 201);
});
exports.sensorUpdate = asyncHandler(async (req, res) => {
  const s = await Sensor.findByIdAndUpdate(req.params.id, { is_active: !!req.body.is_active }, { new: true }).lean();
  if (!s) throw new HttpError(404, 'Device not found');
  ok(res, { id: s._id, is_active: s.is_active });
});
exports.sensorRotate = asyncHandler(async (req, res) => {
  const key = randomKey();
  const s = await Sensor.findByIdAndUpdate(req.params.id, { api_key_hash: sha256(key) });
  if (!s) throw new HttpError(404, 'Device not found');
  ok(res, { device_id: s.device_id, device_api_key: key });
});

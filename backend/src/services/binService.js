const { Bin, Sensor, SensorReading } = require('../models');
const { levelFromDistance, statusFromLevel } = require('../utils/level');
const { HttpError } = require('../utils/errors');
const alertService = require('./alertService');
const sockets = require('../sockets');

/** Accept one validated sensor payload for an authenticated device. */
async function ingestReading(sensor, payload) {
  if (!sensor.bin_id) throw new HttpError(409, 'Device is not linked to a bin');
  const bin = await Bin.findOne({ _id: sensor.bin_id, is_active: true }).lean();
  if (!bin) throw new HttpError(409, 'Linked bin is inactive or missing');

  // The server recomputes the level from the raw distance using the bin's calibration.
  const level = levelFromDistance(payload.distance, bin.empty_distance_cm, bin.full_distance_cm);
  const status = statusFromLevel(level, bin);
  const now = new Date();

  await SensorReading.create({ bin_id: bin._id, sensor_id: sensor._id, distance_cm: payload.distance, waste_level: level,
    device_timestamp: payload.timestamp ? new Date(payload.timestamp) : undefined, recorded_at: now, is_simulated: !!sensor.is_simulated });
  await Bin.updateOne({ _id: bin._id }, { waste_level: level, status, last_reading_at: now });
  const tele = { last_seen_at: now };
  if (payload.rssi != null) tele.last_rssi = payload.rssi;
  if (payload.firmware) tele.firmware = payload.firmware;
  if (payload.uptime != null) tele.last_uptime_s = payload.uptime;
  await Sensor.updateOne({ _id: sensor._id }, tele);

  sockets.broadcast('bin:update', { id: String(bin._id), bin_code: bin.bin_code, name: bin.name, waste_level: level, status, distance_cm: payload.distance,
    last_reading_at: now.toISOString(), is_simulated: !!sensor.is_simulated, previous_status: bin.status });
  await alertService.evaluateBin({ ...bin, waste_level: level, status }, status, level).catch(() => {});
  return { bin_id: String(bin._id), waste_level: level, status, is_simulated: !!sensor.is_simulated };
}
module.exports = { ingestReading };

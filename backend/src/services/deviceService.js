const { DeviceEvent, DeviceTelemetry, Sensor } = require('../models');
const { getSettings } = require('../utils/settings');
const sockets = require('../sockets');

const TELEMETRY_EVERY_MS = 5 * 60_000;
const expiry = async () => new Date(Date.now() + Number((await getSettings()).telemetry_retention_days) * 86400_000);
const lastSample = new Map();

async function logEvent(sensorId, event, detail) {
  await DeviceEvent.create({ sensor_id: sensorId, event, detail, at: new Date(), expires_at: await expiry() });
}

/** Record that an authenticated device talked to us: last-seen, telemetry and offline -> online transition. */
async function touch(sensor, payload = {}) {
  const now = new Date();
  const set = { last_seen_at: now, online: true };
  if (payload.rssi != null) set.last_rssi = payload.rssi;
  if (payload.firmware) set.firmware = payload.firmware;
  if (payload.uptime != null) set.last_uptime_s = payload.uptime;
  if (payload.battery != null) set.last_battery_pct = payload.battery;
  if (payload.temperature != null) set.last_temperature_c = payload.temperature;
  await Sensor.updateOne({ _id: sensor._id }, set);

  const id = String(sensor._id);
  if (!sensor.online) {
    await logEvent(sensor._id, 'online');
    sockets.broadcast('device:online', { id, device_id: sensor.device_id, device_type: sensor.device_type || 'bin_sensor' });
  }
  if (now - (lastSample.get(id) || 0) >= TELEMETRY_EVERY_MS && [payload.rssi, payload.battery, payload.temperature, payload.uptime].some((x) => x != null)) {
    lastSample.set(id, now.getTime());
    await DeviceTelemetry.create({ sensor_id: sensor._id, at: now, rssi: payload.rssi, battery_pct: payload.battery, temperature_c: payload.temperature,
      uptime_s: payload.uptime, firmware: payload.firmware, expires_at: await expiry() });
  }
}
module.exports = { touch, logEvent };

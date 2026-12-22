const { Sensor } = require('../models');
const { sha256, safeEqual } = require('../utils/crypto');
const { HttpError, asyncHandler } = require('../utils/errors');
/** IoT devices authenticate with X-Device-Key (stored only as a SHA-256 hash). */
const deviceAuth = asyncHandler(async (req, _res, next) => {
  const key = req.headers['x-device-key'];
  const deviceId = req.body && req.body.deviceId;
  if (!key || !deviceId) throw new HttpError(401, 'deviceId and X-Device-Key are required');
  const s = await Sensor.findOne({ device_id: String(deviceId), is_active: true }).lean();
  if (!s || !safeEqual(s.api_key_hash, sha256(String(key)))) throw new HttpError(401, 'Unknown device or bad key');
  req.sensor = s;
  next();
});
module.exports = { deviceAuth };

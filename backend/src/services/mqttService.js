/**
 * Optional MQTT ingest (set MQTT_URL). Devices publish JSON to  <prefix>/<deviceId>/reading :
 *   { "key": "<device key>", "distance": 30, "wasteLevel": 70, "timestamp": "2026-12-08T10:00:00Z" }
 * The same device key + validation + ingest path as HTTP is used. Use mqtts:// and broker ACLs in production.
 */
const cfg = require('../config/env');
const logger = require('../utils/logger');
const { Sensor } = require('../models');
const { sha256, safeEqual } = require('../utils/crypto');
const { sensorData } = require('../validators');
const binService = require('./binService');

function start() {
  if (!cfg.mqtt.url) return null;
  const mqtt = require('mqtt');
  const client = mqtt.connect(cfg.mqtt.url, { username: cfg.mqtt.username, password: cfg.mqtt.password, reconnectPeriod: 5000 });
  const topic = `${cfg.mqtt.prefix}/+/reading`;
  client.on('connect', () => { logger.info(`MQTT connected, subscribing to ${topic}`); client.subscribe(topic, { qos: 1 }); });
  client.on('error', (e) => logger.warn('MQTT error:', e.message));
  client.on('message', async (t, buf) => {
    try {
      const deviceId = t.split('/')[1];
      const body = JSON.parse(buf.toString());
      const parsed = sensorData.safeParse({ ...body, deviceId });
      if (!parsed.success) return logger.warn(`MQTT ${deviceId}: invalid payload`);
      const s = await Sensor.findOne({ device_id: deviceId, is_active: true }).lean();
      if (!s || !body.key || !safeEqual(s.api_key_hash, sha256(String(body.key)))) return logger.warn(`MQTT ${deviceId}: rejected (unknown device or bad key)`);
      await binService.ingestReading(s, parsed.data);
    } catch (e) { logger.warn('MQTT message failed:', e.message); }
  });
  return client;
}
module.exports = { start };

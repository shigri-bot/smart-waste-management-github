/**
 * Registers a SIMULATED GPS tracker (SIM-GPS-n) for every vehicle that has no tracker, and adds the keys to
 * iot/esp32/simulator/devices.json. Run: node src/migrations/add-sim-trackers.js   (demo only)
 * Skip vehicles that will get real hardware with --only REG1,REG2
 */
const fs = require('fs'); const path = require('path');
const { connect, mongoose } = require('../config/db');
const { Vehicle, Sensor } = require('../models');
const { randomKey, sha256 } = require('../utils/crypto');

(async () => {
  await connect();
  const i = process.argv.indexOf('--only');
  const only = i > -1 ? process.argv[i + 1].split(',') : null;
  const file = path.join(__dirname, '../../../iot/esp32/simulator/devices.json');
  const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { note: 'SIMULATED device keys only. Do not commit.', devices: [] };
  data.trackers = data.trackers || [];
  let n = await Sensor.countDocuments({ device_type: 'gps_tracker', is_simulated: true });
  for (const v of await Vehicle.find({ status: { $ne: 'inactive' } }).sort({ reg_number: 1 }).lean()) {
    if (only && !only.includes(v.reg_number)) continue;
    if (await Sensor.exists({ vehicle_id: v._id })) continue;
    const deviceId = `SIM-GPS-${String(++n).padStart(3, '0')}`, key = randomKey();
    await Sensor.create({ device_id: deviceId, device_type: 'gps_tracker', vehicle_id: v._id, api_key_hash: sha256(key), is_simulated: true });
    data.trackers.push({ deviceId, apiKey: key, vehicleId: v.reg_number });
    console.log(`SIMULATED tracker ${deviceId} -> ${v.reg_number}`);
  }
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  await mongoose.disconnect();
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });

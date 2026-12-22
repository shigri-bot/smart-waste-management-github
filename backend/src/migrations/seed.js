/**
 * Demo seed. Creates the admin (from env), a supervisor and viewer, 3 drivers, 3 vehicles, time slots, 12 bins,
 * SIMULATED sensors and 7 days of SIMULATED readings. Every simulated reading is flagged is_simulated = true and is never
 * shown as hardware data. Writes iot/esp32/simulator/devices.json with the demo device keys.
 */
const fs = require('fs'); const path = require('path');
const bcrypt = require('bcryptjs');
const { connect, mongoose } = require('../config/db');
const M = require('../models');
const { randomKey, sha256 } = require('../utils/crypto');
const { levelFromDistance, statusFromLevel } = require('../utils/level');
const perms = require('../utils/permissions');

const adminEmail = process.env.SEED_ADMIN_EMAIL || 'admin@smartwaste.pk';
const adminPass = process.env.SEED_ADMIN_PASSWORD || 'ChangeMe!2026';
const staffPass = process.env.SEED_STAFF_PASSWORD || 'Staff!2026';
const empPass = process.env.SEED_EMPLOYEE_PASSWORD || 'Employee!2026';

const BINS = [ // demo coordinates around Islamabad (approximate)
  ['F-6 Markaz', 'Super Market, F-6', 33.7294, 73.0931], ['F-7 Jinnah Super', 'Jinnah Super Market, F-7', 33.7215, 73.0560],
  ['Blue Area East', 'Jinnah Avenue, Blue Area', 33.7100, 73.0640], ['Blue Area West', 'Jinnah Avenue near Centaurus', 33.7080, 73.0500],
  ['G-9 Markaz', 'Karachi Company, G-9', 33.6900, 73.0360], ['G-8 Park', 'G-8 Markaz', 33.6980, 73.0480],
  ['I-8 Markaz', 'I-8 Markaz', 33.6650, 73.0750], ['F-10 Markaz', 'F-10 Markaz', 33.6960, 73.0100],
  ['E-11 Main', 'E-11 Service Road', 33.7040, 72.9740], ['H-8 Hospital Rd', 'Near H-8 Hospital', 33.6790, 73.0450],
  ['Sector D-12', 'D-12 Markaz', 33.6990, 72.9840], ['Faisal Mosque Rd', 'Faisal Avenue', 33.7290, 73.0370],
];

(async () => {
  await connect();
  try {
    if (await M.User.exists({ email: adminEmail })) { console.log('Already seeded - nothing to do.'); return; }
    await Promise.all(Object.values(M.models).map((m) => m.createCollection().catch(() => {})));
    await Promise.all(Object.values(M.models).map((m) => m.syncIndexes()));

    const admin = await M.User.create({ email: adminEmail, password_hash: await bcrypt.hash(adminPass, 12), role: 'admin', full_name: 'System Administrator', phone: '+920000000000' });
    await M.Admin.create({ user_id: admin._id });
    const sh = await bcrypt.hash(staffPass, 12);
    for (const [name, email, role] of [['Sara Supervisor', 'supervisor@smartwaste.pk', 'supervisor'], ['Vik Viewer', 'viewer@smartwaste.pk', 'viewer']])
      await M.User.create({ email, password_hash: sh, role, full_name: name, permissions: perms.ROLE_PRESETS[role], created_by: admin._id });

    const veh = [];
    for (const [reg, type, cap] of [['ICT-1024', 'Compactor truck', 6000], ['ICT-2048', 'Compactor truck', 6000], ['ICT-3071', 'Pickup loader', 2500]])
      veh.push(await M.Vehicle.create({ reg_number: reg, vehicle_type: type, capacity_liters: cap }));

    const emps = []; const eh = await bcrypt.hash(empPass, 12);
    for (const [i, [name, email, shift]] of [['Ali Raza', 'ali.raza@smartwaste.pk', 'morning'], ['Bilal Ahmed', 'bilal.ahmed@smartwaste.pk', 'morning'], ['Sana Malik', 'sana.malik@smartwaste.pk', 'evening']].entries()) {
      const u = await M.User.create({ email, password_hash: eh, role: 'employee', full_name: name, phone: `+92300000000${i}`, permissions: [] });
      emps.push(await M.Employee.create({ user_id: u._id, employee_code: `EMP-00${i + 1}`, shift, vehicle_id: veh[i]._id, address: 'Islamabad' }));
    }
    await M.TimeSlot.insertMany([['Early morning', '05:00', '08:00'], ['Morning', '08:00', '12:00'], ['Afternoon', '12:00', '16:00'], ['Evening', '16:00', '20:00']].map(([label, start_time, end_time]) => ({ label, start_time, end_time })));

    const devices = []; const STEP_MIN = 30, DAYS = 7, now = Date.now();
    for (const [i, [name, loc, lat, lng]] of BINS.entries()) {
      const code = `BIN-${String(i + 1).padStart(3, '0')}`;
      const bin = await M.Bin.create({ bin_code: code, name, location_text: loc, latitude: lat, longitude: lng, capacity_liters: 240 });
      const key = randomKey();
      const sensor = await M.Sensor.create({ device_id: code, bin_id: bin._id, api_key_hash: sha256(key), is_simulated: true, firmware: 'simulator-1.0' });
      devices.push({ deviceId: code, apiKey: key });

      // simulated sawtooth history: each bin fills at its own pace, daytime faster, emptied at >= 95%
      let level = Math.random() * 30; const base = 0.5 + Math.random() * 1.6; // % per hour
      const rows = [], collected = [];
      for (let t = now - DAYS * 86400_000; t <= now; t += STEP_MIN * 60_000) {
        const h = new Date(t).getHours();
        level = Math.min(100, level + (base * (h >= 8 && h <= 20 ? 1.4 : 0.5) * STEP_MIN) / 60 + (Math.random() - 0.4) * 0.4);
        if (level >= 95 && t < now - 3 * 3600_000) { collected.push([t, level]); level = 2 + Math.random() * 4; }
        level = Math.max(0, level);
        rows.push({ bin_id: bin._id, sensor_id: sensor._id, distance_cm: Number((bin.empty_distance_cm * (1 - level / 100)).toFixed(1)), waste_level: Number(level.toFixed(1)), recorded_at: new Date(t), is_simulated: true });
      }
      await M.SensorReading.insertMany(rows);
      if (collected.length) await M.WasteCollection.insertMany(collected.map(([t, lvl]) => ({ bin_id: bin._id, employee_id: emps[i % 3]._id, vehicle_id: veh[i % 3]._id,
        status: 'collected', level_before: Number(lvl.toFixed(1)), collected_at: new Date(t), notes: 'Seeded demo history' })));
      const last = rows[rows.length - 1].waste_level;
      await M.Bin.updateOne({ _id: bin._id }, { waste_level: last, status: statusFromLevel(last, bin), last_reading_at: new Date(),
        last_collected_at: collected.length ? new Date(collected[collected.length - 1][0]) : null });
      await M.Sensor.updateOne({ _id: sensor._id }, { last_seen_at: new Date() });
    }
    const out = path.join(__dirname, '../../../iot/esp32/simulator/devices.json');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify({ note: 'DEMO device keys - SIMULATED sensors only. Do not commit.', devices }, null, 2));
    console.log(`Seeded.\n  Admin:      ${adminEmail} / ${adminPass}\n  Supervisor: supervisor@smartwaste.pk / ${staffPass}\n  Viewer:     viewer@smartwaste.pk / ${staffPass}\n  Driver:     ali.raza@smartwaste.pk / ${empPass}\n  Simulator keys -> ${out}`);
  } catch (e) { console.error('Seed failed:', e.message); process.exitCode = 1; }
  finally { await mongoose.disconnect(); }
})();

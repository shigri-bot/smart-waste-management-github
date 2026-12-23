const { Bin, Employee, Vehicle, WasteCollection, Sensor, SensorReading, Route, Alert, User, Schedule, TimeSlot } = require('../models');
const { asyncHandler, ok } = require('../utils/errors');
const predictionService = require('../services/predictionService');
const D = require('../utils/dates');

const avg = (a) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
const round1 = (n) => Math.round(n * 10) / 10;

exports.admin = asyncHandler(async (_req, res) => {
  const act = { is_active: true };
  const [total_bins, active_bins, full_bins, critical_bins, offline_bins, employees, available_vehicles, pending_collections, completed_collections, simulated_sensors, hardware_sensors] = await Promise.all([
    Bin.countDocuments(act), Bin.countDocuments({ ...act, status: { $ne: 'offline' } }), Bin.countDocuments({ ...act, status: 'full' }), Bin.countDocuments({ ...act, status: 'critical' }),
    Bin.countDocuments({ ...act, status: 'offline' }), Employee.countDocuments({ status: { $ne: 'inactive' } }), Vehicle.countDocuments({ status: 'available' }),
    WasteCollection.countDocuments({ status: { $in: ['pending', 'assigned', 'in_progress'] } }), WasteCollection.countDocuments({ status: 'collected' }),
    Sensor.countDocuments({ is_simulated: true, is_active: true, device_type: { $ne: 'gps_tracker' } }), Sensor.countDocuments({ is_simulated: false, is_active: true, device_type: { $ne: 'gps_tracker' } })]);
  const cards = { total_bins, active_bins, full_bins, critical_bins, offline_bins, employees, available_vehicles, pending_collections, completed_collections, simulated_sensors, hardware_sensors };

  const since24 = new Date(Date.now() - 24 * 3600_000), since30 = D.days(D.ymd(Date.now() - 29 * 86400_000), D.ymd(Date.now()));
  const group = (fmt, since) => WasteCollection.aggregate([{ $match: { collected_at: { $gte: since }, status: { $in: ['collected', 'failed'] } } },
    { $group: { _id: { k: D.dts(fmt, '$collected_at'), s: '$status' }, n: { $sum: 1 } } }]);
  const [weeklyRaw, monthlyRaw] = await Promise.all([group('%G-W%V', new Date(Date.now() - 84 * 86400_000)), group('%Y-%m', new Date(Date.now() - 190 * 86400_000))]);
  const [lvl, coll, statusDist, completion, vehRoutes, vehicles, attentionBins, openAlerts, ongoingRoutes, latestReadings] = await Promise.all([
    SensorReading.aggregate([{ $match: { recorded_at: { $gt: since24 } } }, { $group: { _id: D.dts('%Y-%m-%d %H'), avg: { $avg: '$waste_level' }, max: { $max: '$waste_level' } } }, { $sort: { _id: 1 } }]),
    WasteCollection.aggregate([{ $match: { collected_at: { $gte: new Date(Date.now() - 31 * 86400_000) }, status: { $in: ['collected', 'failed'] } } },
      { $group: { _id: { d: D.dts('%Y-%m-%d', '$collected_at'), s: '$status' }, n: { $sum: 1 } } }]),
    Bin.aggregate([{ $match: act }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    WasteCollection.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Route.aggregate([{ $match: { status: 'completed' } }, { $group: { _id: '$vehicle_id', completed_routes: { $sum: 1 }, km: { $sum: '$total_distance_km' } } }]),
    Vehicle.find().select('reg_number').sort({ reg_number: 1 }).lean(),
    Bin.find({ ...act, status: { $in: ['nearly_full', 'full', 'critical'] } }).sort({ waste_level: -1 }).limit(8).select('bin_code name location_text waste_level status last_reading_at').lean(),
    Alert.find({ status: { $ne: 'resolved' } }).sort({ created_at: -1 }).limit(40).lean(),
    Route.find({ status: 'in_progress' }).lean(),
    SensorReading.find().sort({ recorded_at: -1 }).limit(8).lean(),
  ]);

  const levelTrend = lvl.map((r) => ({ label: D.hourLabel(r._id), avg_level: round1(r.avg), max_level: r.max }));
  const cm = new Map(coll.map((c) => [`${c._id.d}|${c._id.s}`, c.n]));
  const collectionsDaily = since30.map((d) => ({ label: D.label(d), collected: cm.get(`${d}|collected`) || 0, failed: cm.get(`${d}|failed`) || 0 }));
  const bucket = (raw, keys) => keys.map((k) => ({ label: k, collected: raw.find((r) => r._id.k === k && r._id.s === 'collected')?.n || 0, failed: raw.find((r) => r._id.k === k && r._id.s === 'failed')?.n || 0 }));
  const collectionsWeekly = bucket(weeklyRaw, [...new Set(weeklyRaw.map((r) => r._id.k))].sort());
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - (5 - i)); return d.toISOString().slice(0, 7); });
  const collectionsMonthly = bucket(monthlyRaw, months);
  const vehicleUtil = vehicles.map((v) => { const r = vehRoutes.find((x) => String(x._id) === String(v._id)); return { reg_number: v.reg_number, completed_routes: r?.completed_routes || 0, km: round1(r?.km || 0) }; });

  // estimated waste generated per day = sum of positive level increases x bin capacity (collection drops are ignored)
  const readings = await SensorReading.find({ recorded_at: { $gt: new Date(Date.now() - 14 * 86400_000) } }).sort({ bin_id: 1, recorded_at: 1 }).select('bin_id waste_level recorded_at').lean();
  const caps = new Map((await Bin.find().select('capacity_liters').lean()).map((b) => [String(b._id), b.capacity_liters]));
  const gen = new Map(); let prev = null;
  for (const r of readings) {
    if (prev && String(prev.bin_id) === String(r.bin_id)) {
      const diff = r.waste_level - prev.waste_level;
      if (diff > 0) { const k = D.ymd(r.recorded_at); gen.set(k, (gen.get(k) || 0) + (diff * (caps.get(String(r.bin_id)) || 0)) / 100); }
    }
    prev = r;
  }
  const generation = [...gen.entries()].sort().map(([d, l]) => ({ label: D.label(d), liters: Math.round(l) }));

  const preds = await predictionService.latestPerBin();
  const hz = {};
  preds.forEach((p) => p.horizons.forEach((h) => { (hz[h.hours] ||= []).push(h.level); }));
  const predictedTrend = [{ label: 'Now', level: avg(preds.map((p) => p.current_level)) }, ...Object.keys(hz).sort((a, b) => a - b).map((h) => ({ label: `+${h}h`, level: avg(hz[h]) }))];

  const rank = { critical: 0, high: 1, medium: 2, low: 3 };
  const alertBins = new Map((await Bin.find({ _id: { $in: openAlerts.map((a) => a.bin_id).filter(Boolean) } }).select('bin_code').lean()).map((b) => [String(b._id), b.bin_code]));
  const alerts = openAlerts.sort((a, b) => rank[a.priority] - rank[b.priority] || b.created_at - a.created_at).slice(0, 8)
    .map((a) => ({ id: a._id, type: a.type, priority: a.priority, message: a.message, created_at: a.created_at, bin_code: alertBins.get(String(a.bin_id)) || null }));

  const emps = await Employee.find({ _id: { $in: ongoingRoutes.map((r) => r.employee_id).filter(Boolean) } }).lean();
  const users = new Map((await User.find({ _id: { $in: emps.map((e) => e.user_id) } }).select('full_name').lean()).map((u) => [String(u._id), u.full_name]));
  const rv = new Map((await Vehicle.find({ _id: { $in: ongoingRoutes.map((r) => r.vehicle_id).filter(Boolean) } }).select('reg_number').lean()).map((v) => [String(v._id), v.reg_number]));
  const ongoing = ongoingRoutes.map((r) => { const e = emps.find((x) => String(x._id) === String(r.employee_id)); return { id: r._id, name: r.name, reg_number: rv.get(String(r.vehicle_id)), driver: e ? users.get(String(e.user_id)) : null,
    done: r.stops.filter((s) => s.status !== 'pending').length, total: r.stops.length }; });
  const lb = new Map((await Bin.find({ _id: { $in: latestReadings.map((r) => r.bin_id) } }).select('bin_code name').lean()).map((b) => [String(b._id), b]));
  const latest = latestReadings.map((r) => ({ recorded_at: r.recorded_at, waste_level: r.waste_level, distance_cm: r.distance_cm, is_simulated: r.is_simulated, bin_code: lb.get(String(r.bin_id))?.bin_code, name: lb.get(String(r.bin_id))?.name }));

  ok(res, { cards, levelTrend, collectionsDaily, collectionsWeekly, collectionsMonthly, statusDist: statusDist.map((s) => ({ status: s._id, count: s.count })), completion: completion.map((s) => ({ status: s._id, count: s.count })),
    generation, vehicleUtil, predictedTrend, attention: attentionBins, alerts, ongoing, latest });
});

exports.employee = asyncHandler(async (req, res) => {
  const id = req.user.employee_id;
  const today = D.startOf(D.ymd(Date.now()));
  const [active_routes, pending_tasks, collected_today, collected_total, vehicleDoc, schedules] = await Promise.all([
    Route.countDocuments({ employee_id: id, status: { $in: ['assigned', 'in_progress'] } }),
    WasteCollection.countDocuments({ employee_id: id, status: { $in: ['assigned', 'in_progress'] } }),
    WasteCollection.countDocuments({ employee_id: id, status: 'collected', collected_at: { $gte: today } }),
    WasteCollection.countDocuments({ employee_id: id, status: 'collected' }),
    Employee.findById(id).select('vehicle_id').lean().then((e) => (e?.vehicle_id ? Vehicle.findById(e.vehicle_id).lean() : null)),
    Schedule.find({ employee_id: id, collection_date: { $gte: D.ymd(Date.now()) } }).sort({ collection_date: 1 }).limit(10).lean(),
  ]);
  const slots = new Map((await TimeSlot.find({ _id: { $in: schedules.map((s) => s.time_slot_id).filter(Boolean) } }).lean()).map((t) => [String(t._id), t]));
  const next = schedules.map((s) => ({ ...s, slot_label: slots.get(String(s.time_slot_id))?.label || null, start_time: slots.get(String(s.time_slot_id))?.start_time || '00:00' }))
    .sort((a, b) => (a.collection_date + a.start_time).localeCompare(b.collection_date + b.start_time)).slice(0, 3);
  ok(res, { cards: { active_routes, pending_tasks, collected_today, collected_total }, next_schedules: next, vehicle: vehicleDoc });
});

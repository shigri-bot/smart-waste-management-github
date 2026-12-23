const { Bin, Employee, Vehicle, WasteCollection, Sensor, SensorReading, Route, AiPrediction, User, Report } = require('../models');
const { HttpError, asyncHandler, ok } = require('../utils/errors');
const D = require('../utils/dates');

const range = (req) => {
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : D.ymd(Date.now());
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : D.ymd(Date.now() - 29 * 86400_000);
  return [from, to];
};
const cols = (...s) => s.map((x) => { const [key, label] = x.split(':'); return { key, label }; });
const sum = (rows, k) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);
const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
const inRange = (field, from, to) => ({ [field]: { $gte: D.startOf(from), $lt: D.endOf(to) } });
/** Count collected/failed grouped by a date format. */
async function collGrouped(format, from, to) {
  const rows = await WasteCollection.aggregate([{ $match: { ...inRange('collected_at', from, to), status: { $in: ['collected', 'failed'] } } },
    { $group: { _id: { k: D.dts(format, '$collected_at'), s: '$status' }, n: { $sum: 1 } } }]);
  const m = new Map(); rows.forEach((r) => { const e = m.get(r._id.k) || { collected: 0, failed: 0 }; e[r._id.s] = r.n; m.set(r._id.k, e); });
  return m;
}

// Each report returns { title, columns, rows, summary, chart } from real database data.
const REPORTS = {
  async summary() {
    const [total_bins, full_or_critical, collections_done, active_employees, vehicles_in_service] = await Promise.all([
      Bin.countDocuments({ is_active: true }), Bin.countDocuments({ is_active: true, status: { $in: ['full', 'critical'] } }), WasteCollection.countDocuments({ status: 'collected' }),
      Employee.countDocuments({ status: 'active' }), Vehicle.countDocuments({ status: { $ne: 'inactive' } })]);
    const r = { total_bins, full_or_critical, collections_done, active_employees, vehicles_in_service };
    return { title: 'Operations summary', columns: cols('metric:Metric', 'value:Value'), rows: Object.entries(r).map(([metric, value]) => ({ metric: metric.replace(/_/g, ' '), value })), summary: r };
  },
  async bin_status() {
    const rows = await Bin.find({ is_active: true }).sort({ waste_level: -1 }).select('bin_code name location_text status waste_level last_reading_at -_id').lean();
    const dist = {}; rows.forEach((r) => { dist[r.status] = (dist[r.status] || 0) + 1; });
    return { title: 'Bin status distribution', rows, summary: dist, columns: cols('bin_code:Bin', 'name:Name', 'location_text:Location', 'status:Status', 'waste_level:Level %', 'last_reading_at:Last reading'),
      chart: { type: 'pie', x: 'status', series: Object.entries(dist).map(([status, count]) => ({ status, count })) } };
  },
  async collections_daily(from, to) {
    const m = await collGrouped('%Y-%m-%d', from, to);
    const rows = D.days(from, to).map((day) => ({ day, collected: m.get(day)?.collected || 0, failed: m.get(day)?.failed || 0 }));
    return { title: 'Collection activity', rows, columns: cols('day:Date', 'collected:Collected', 'failed:Failed'), summary: { collected: sum(rows, 'collected'), failed: sum(rows, 'failed') }, chart: { type: 'bar', x: 'day', series: ['collected', 'failed'] } };
  },
  async collections_weekly(from, to) {
    const m = await collGrouped('%G-W%V', from, to);
    const rows = [...m.entries()].sort().map(([week, v]) => ({ week, collected: v.collected, failed: v.failed }));
    return { title: 'Weekly collection performance (ISO weeks)', rows, columns: cols('week:Week', 'collected:Collected', 'failed:Failed'), summary: { collected: sum(rows, 'collected'), failed: sum(rows, 'failed') }, chart: { type: 'bar', x: 'week', series: ['collected', 'failed'] } };
  },
  async collections_monthly(from, to) {
    const m = await collGrouped('%Y-%m', from, to);
    const rows = [...m.entries()].sort().map(([month, v]) => ({ month, collected: v.collected, failed: v.failed }));
    return { title: 'Monthly collection performance', rows, columns: cols('month:Month', 'collected:Collected', 'failed:Failed'), summary: { collected: sum(rows, 'collected'), failed: sum(rows, 'failed') }, chart: { type: 'bar', x: 'month', series: ['collected', 'failed'] } };
  },
  async employee_performance(from, to) {
    const agg = await WasteCollection.aggregate([{ $match: { ...inRange('collected_at', from, to), status: { $in: ['collected', 'failed'] } } }, { $group: { _id: { e: '$employee_id', s: '$status' }, n: { $sum: 1 } } }]);
    const emps = await Employee.find().sort({ employee_code: 1 }).lean();
    const users = new Map((await User.find({ _id: { $in: emps.map((e) => e.user_id) } }).select('full_name').lean()).map((u) => [String(u._id), u.full_name]));
    const n = (e, s) => agg.find((a) => String(a._id.e) === String(e) && a._id.s === s)?.n || 0;
    const rows = emps.map((e) => { const c = n(e._id, 'collected'), f = n(e._id, 'failed'); return { employee_code: e.employee_code, full_name: users.get(String(e.user_id)), collected: c, failed: f, success_rate: c + f ? r1((100 * c) / (c + f)) : null }; })
      .sort((a, b) => b.collected - a.collected);
    return { title: 'Employee performance', rows, columns: cols('employee_code:ID', 'full_name:Employee', 'collected:Collected', 'failed:Failed', 'success_rate:Success %'), summary: { employees: rows.length }, chart: { type: 'bar', x: 'full_name', series: ['collected', 'failed'] } };
  },
  async vehicle_utilization(from, to) {
    const agg = await Route.aggregate([{ $match: inRange('created_at', from, to) }, { $group: { _id: '$vehicle_id', routes: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }, planned_km: { $sum: '$total_distance_km' } } }]);
    const rows = (await Vehicle.find().lean()).map((v) => { const a = agg.find((x) => String(x._id) === String(v._id)); return { reg_number: v.reg_number, vehicle_type: v.vehicle_type, status: v.status, routes: a?.routes || 0, completed: a?.completed || 0, planned_km: r1(a?.planned_km || 0) }; })
      .sort((a, b) => b.routes - a.routes);
    return { title: 'Vehicle utilization', rows, columns: cols('reg_number:Vehicle', 'vehicle_type:Type', 'status:Status', 'routes:Routes', 'completed:Completed', 'planned_km:Planned km (est.)'), summary: { routes: sum(rows, 'routes') }, chart: { type: 'bar', x: 'reg_number', series: ['routes', 'completed'] } };
  },
  /** Compare each ~1h-ahead prediction with the real reading closest to its target time. */
  async prediction_accuracy(from, to) {
    const preds = await AiPrediction.find({ ...inRange('created_at', from, to), created_at: { $gte: D.startOf(from), $lt: new Date(Math.min(D.endOf(to).getTime(), Date.now() - 70 * 60_000)) } }).sort({ created_at: -1 }).limit(400).lean();
    const err = {};
    for (const p of preds) {
      const h1 = p.horizons.find((h) => h.hours === 1); if (!h1) continue;
      const target = p.created_at.getTime() + 3600_000;
      const cand = await SensorReading.find({ bin_id: p.bin_id, recorded_at: { $gte: new Date(target - 10 * 60_000), $lte: new Date(target + 10 * 60_000) } }).select('waste_level recorded_at').lean();
      if (!cand.length) continue;
      const a = cand.sort((x, y) => Math.abs(x.recorded_at - target) - Math.abs(y.recorded_at - target))[0];
      (err[p.method] ||= []).push(h1.level - a.waste_level);
    }
    const rows = Object.entries(err).map(([method, e]) => ({ method, samples: e.length, mae: r2(e.reduce((s, x) => s + Math.abs(x), 0) / e.length), rmse: r2(Math.sqrt(e.reduce((s, x) => s + x * x, 0) / e.length)) }));
    return { title: 'AI prediction accuracy (1-hour horizon vs. real readings)', rows, columns: cols('method:Method', 'samples:Samples', 'mae:MAE (pts)', 'rmse:RMSE (pts)'), summary: { evaluated: sum(rows, 'samples') }, chart: { type: 'bar', x: 'method', series: ['mae', 'rmse'] } };
  },
  async sensor_connectivity() {
    const sensors = await Sensor.find({ device_type: { $ne: 'gps_tracker' } }).sort({ device_id: 1 }).lean();
    const bins = new Map((await Bin.find({ _id: { $in: sensors.map((s) => s.bin_id).filter(Boolean) } }).select('bin_code').lean()).map((b) => [String(b._id), b.bin_code]));
    const counts = await SensorReading.aggregate([{ $match: { recorded_at: { $gt: new Date(Date.now() - 86400_000) } } }, { $group: { _id: '$sensor_id', n: { $sum: 1 } } }]);
    const rows = sensors.map((s) => ({ device_id: s.device_id, bin_code: bins.get(String(s.bin_id)) || null, source: s.is_simulated ? 'Simulated' : 'Hardware', last_seen_at: s.last_seen_at || null,
      connection: !s.last_seen_at ? 'Never connected' : Date.now() - s.last_seen_at.getTime() > 15 * 60_000 ? 'Offline' : 'Online', readings_24h: counts.find((c) => String(c._id) === String(s._id))?.n || 0 }));
    const c = {}; rows.forEach((r) => { c[r.connection] = (c[r.connection] || 0) + 1; });
    return { title: 'Sensor connectivity', rows, columns: cols('device_id:Device', 'bin_code:Bin', 'source:Source', 'connection:Connection', 'last_seen_at:Last seen', 'readings_24h:Readings (24h)'), summary: c,
      chart: { type: 'pie', x: 'connection', series: Object.entries(c).map(([connection, count]) => ({ connection, count })) } };
  },
  async collection_efficiency(from, to) {
    const agg = await WasteCollection.aggregate([{ $match: { ...inRange('collected_at', from, to), status: 'collected' } }, { $group: { _id: '$bin_id', collections: { $sum: 1 }, avg: { $avg: '$level_before' } } }]);
    const rows = (await Bin.find({ is_active: true }).lean()).map((b) => { const a = agg.find((x) => String(x._id) === String(b._id)); return { bin_code: b.bin_code, name: b.name, collections: a?.collections || 0, avg_level_at_collection: a?.avg != null ? r1(a.avg) : null }; })
      .sort((a, b) => b.collections - a.collections);
    return { title: 'Collection efficiency (average fill level when emptied)', rows, columns: cols('bin_code:Bin', 'name:Name', 'collections:Collections', 'avg_level_at_collection:Avg level at pickup %'), summary: { bins: rows.length }, chart: { type: 'bar', x: 'bin_code', series: ['collections'] } };
  },
};

exports.run = asyncHandler(async (req, res) => {
  const fn = REPORTS[req.params.type];
  if (!fn) throw new HttpError(404, `Unknown report. Available: ${Object.keys(REPORTS).join(', ')}`);
  const [from, to] = range(req);
  const data = await fn(from, to);
  await Report.create({ report_type: req.params.type, params: { from, to }, generated_by: req.user.id });
  ok(res, { type: req.params.type, from, to, generated_at: new Date().toISOString(), ...data });
});
exports.types = (_req, res) => ok(res, Object.keys(REPORTS));

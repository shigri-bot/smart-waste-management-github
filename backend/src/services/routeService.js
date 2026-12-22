const { Bin, Route, Vehicle, Employee, User, AiPrediction } = require('../models');
const { haversine } = require('../utils/geo');
const { getSettings } = require('../utils/settings');
const { HttpError } = require('../utils/errors');
const { plan } = require('../utils/planner');
const ai = require('./aiClient');
const logger = require('../utils/logger');

const OPEN = ['draft', 'assigned', 'in_progress'];

async function generate({ minLevel, predictHours, vehicleIds, userId }) {
  const s = await getSettings();
  const depot = { lat: Number(s.depot_lat), lng: Number(s.depot_lng) };
  const minL = minLevel ?? Number(s.route_min_level);
  const ph = predictHours ?? Number(s.route_predict_hours);

  // Bins already waiting on an open route are skipped to avoid double dispatch.
  const openRoutes = await Route.find({ status: { $in: OPEN } }).select('stops').lean();
  const busy = new Set();
  openRoutes.forEach((r) => r.stops.forEach((st) => { if (st.status === 'pending') busy.add(String(st.bin_id)); }));

  const bins = await Bin.find({ is_active: true, waste_level: { $ne: null }, status: { $ne: 'offline' } }).lean();
  const preds = await AiPrediction.aggregate([{ $sort: { created_at: -1 } }, { $group: { _id: '$bin_id', hours_until_full: { $first: '$hours_until_full' } } }]);
  const hours = new Map(preds.map((p) => [String(p._id), p.hours_until_full]));
  const eligible = bins.filter((b) => {
    if (busy.has(String(b._id))) return false;
    const h = hours.get(String(b._id));
    return b.waste_level >= minL || (h != null && h <= ph);
  });
  if (!eligible.length) throw new HttpError(409, 'No bins currently need collection');

  const vq = { status: { $in: ['available', 'assigned'] } };
  if (vehicleIds?.length) vq._id = { $in: vehicleIds };
  const vehicles = await Vehicle.find(vq).sort({ capacity_liters: -1 }).lean();
  if (!vehicles.length) throw new HttpError(409, 'No available vehicles');

  const items = eligible.map((b) => {
    const lvl = Number(b.waste_level);
    const h = hours.get(String(b._id));
    // urgency: fill level + bonus for critical/full + bonus when predicted to fill soon
    let priority = lvl + (b.status === 'critical' ? 40 : b.status === 'full' ? 25 : 0);
    if (h != null) priority += Math.max(0, 20 - Number(h) * 4);
    return { id: String(b._id), bin_code: b.bin_code, name: b.name, lat: b.latitude, lng: b.longitude,
      load: Math.round((b.capacity_liters * lvl) / 100), priority, level: lvl, status: b.status };
  });
  const vlist = vehicles.map((v) => ({ ...v, id: String(v._id) }));
  let result = null, algorithm = 'cheapest-insertion+2opt', note = null;
  if (s.route_engine === 'ortools') {
    try { result = await solveWithOrTools({ depot, items, vlist, roadFactor: Number(s.road_factor) }); algorithm = 'ortools-gls'; }
    catch (e) { logger.warn('OR-Tools unavailable, using built-in planner:', e.message); note = `OR-Tools unavailable (${e.message}); built-in planner used`; algorithm = 'cheapest-insertion+2opt (OR-Tools fallback)'; }
  }
  if (!result) result = plan({ depot, bins: items, vehicles: vlist, roadFactor: Number(s.road_factor) });
  const speed = Number(s.avg_speed_kmh), perStop = Number(s.minutes_per_stop), rf = Number(s.road_factor);

  await Route.deleteMany({ status: 'draft' }); // recalculation replaces earlier drafts
  const ids = [];
  for (const r of result.routes) {
    let prev = depot;
    const stops = r.stops.map((st, i) => { const leg = haversine(prev, st) * rf; prev = st; return { bin_id: st.id, stop_order: i + 1, leg_distance_km: Number(leg.toFixed(2)), status: 'pending' }; });
    const doc = await Route.create({
      name: `Route ${r.vehicle.reg_number} ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, vehicle_id: r.vehicle._id, status: 'draft',
      total_distance_km: Number(r.distanceKm.toFixed(2)), est_duration_min: Math.round((r.distanceKm / speed) * 60 + r.stops.length * perStop),
      est_load_liters: r.load, algorithm, created_by: userId, stops });
    ids.push(String(doc._id));
  }
  return { route_ids: ids, unassigned: result.unassigned.map((b) => b.bin_code), depot, algorithm, note };
}

/** Ask the AI service's OR-Tools solver and convert its answer to the planner's shape. Throws if unavailable. */
async function solveWithOrTools({ depot, items, vlist, roadFactor }) {
  const out = await ai.route({ depot, bins: items.map((b) => ({ id: b.id, lat: b.lat, lng: b.lng, load: b.load, priority: b.priority })),
    vehicles: vlist.map((v) => ({ id: v.id, capacity_liters: v.capacity_liters })), road_factor: roadFactor });
  const byBin = new Map(items.map((b) => [b.id, b])), byVeh = new Map(vlist.map((v) => [v.id, v]));
  return {
    routes: out.routes.map((r) => { const stops = r.stops.map((id) => byBin.get(id)); return { vehicle: byVeh.get(r.vehicle_id), stops, load: stops.reduce((a, b) => a + b.load, 0), distanceKm: r.distance_km }; }),
    unassigned: out.unassigned.map((id) => byBin.get(id)),
  };
}

/** Attach vehicle, driver and stop/bin details so the API keeps one flat, UI-friendly shape. */
async function hydrate(routes) {
  const list = Array.isArray(routes) ? routes : [routes];
  const vIds = [...new Set(list.map((r) => r.vehicle_id).filter(Boolean).map(String))];
  const eIds = [...new Set(list.map((r) => r.employee_id).filter(Boolean).map(String))];
  const bIds = [...new Set(list.flatMap((r) => r.stops.map((s) => String(s.bin_id))))];
  const [vehicles, emps, bins] = await Promise.all([Vehicle.find({ _id: { $in: vIds } }).select('reg_number').lean(), Employee.find({ _id: { $in: eIds } }).lean(), Bin.find({ _id: { $in: bIds } }).lean()]);
  const users = await User.find({ _id: { $in: emps.map((e) => e.user_id) } }).select('full_name').lean();
  const vMap = new Map(vehicles.map((v) => [String(v._id), v])), bMap = new Map(bins.map((b) => [String(b._id), b])), uMap = new Map(users.map((u) => [String(u._id), u]));
  const eMap = new Map(emps.map((e) => [String(e._id), { ...e, full_name: uMap.get(String(e.user_id))?.full_name }]));
  const out = list.map((r) => ({
    ...r,
    reg_number: vMap.get(String(r.vehicle_id))?.reg_number || null,
    driver_name: eMap.get(String(r.employee_id))?.full_name || null,
    employee_code: eMap.get(String(r.employee_id))?.employee_code || null,
    stops: [...r.stops].sort((a, b) => a.stop_order - b.stop_order).map((s) => {
      const b = bMap.get(String(s.bin_id)) || {};
      return { id: s._id, bin_id: s.bin_id, order: s.stop_order, status: s.status, bin_code: b.bin_code, name: b.name, location_text: b.location_text,
        lat: b.latitude, lng: b.longitude, waste_level: b.waste_level, bin_status: b.status, leg_km: s.leg_distance_km };
    }),
  }));
  return Array.isArray(routes) ? out : out[0];
}
module.exports = { plan, generate, hydrate };

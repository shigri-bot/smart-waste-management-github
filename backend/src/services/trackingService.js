/** Vehicle positions from hardware trackers, simulators and drivers' phones all go through recordPosition(). */
const { Vehicle, VehiclePosition, Route, Sensor, Employee, User, Bin } = require('../models');
const { getSettings } = require('../utils/settings');
const { haversine } = require('../utils/geo');
const { trackStep, vehicleState } = require('../utils/gps');
const alertService = require('./alertService');
const routing = require('./routingService');
const sockets = require('../sockets');

const id = (x) => (x == null ? null : String(x));
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function livePayload(v, settings, extra = {}) {
  return { id: id(v._id), reg_number: v.reg_number, lat: v.last_lat ?? null, lng: v.last_lng ?? null, source: v.location_source || null,
    speed_kmh: v.last_speed_kmh ?? null, accuracy_m: v.last_accuracy_m ?? null, satellites: v.last_satellites ?? null, hdop: v.last_hdop ?? null,
    heading: v.last_heading ?? null, last_location_at: v.last_location_at || null, last_seen_at: v.last_seen_at || null, ...vehicleState(v, settings), ...extra };
}

/** fix: { lat, lng, at, speed?, accuracy?, satellites?, hdop?, heading? }  source: hardware | gps | simulated */
async function recordPosition({ vehicle, fix, source, sensorId }) {
  const settings = await getSettings();
  const at = new Date(fix.at);
  // Same fix uploaded twice (retry after a lost response): accept it without counting it again.
  if (await VehiclePosition.exists({ vehicle_id: vehicle._id, recorded_at: at, source })) return { duplicate: true };

  // A fresh hardware tracker outranks the driver's phone.
  const offlineMs = Number(settings.gps_offline_seconds) * 1000;
  const outranked = source === 'gps' && vehicle.location_source === 'hardware' && vehicle.last_location_at && Date.now() - new Date(vehicle.last_location_at) <= offlineMs;

  const route = await Route.findOne({ vehicle_id: vehicle._id, status: 'in_progress' }).lean();
  const onRoute = route && !outranked && at >= new Date(route.started_at);

  let speed = fix.speed;
  const newer = !vehicle.last_location_at || at > new Date(vehicle.last_location_at);
  if (speed == null && newer && vehicle.last_lat != null) { // phones often send no speed
    const hours = (at - new Date(vehicle.last_location_at)) / 3600_000;
    const km = haversine({ lat: vehicle.last_lat, lng: vehicle.last_lng }, fix);
    if (hours > 0 && hours < 0.1) speed = km * 1000 < 15 ? 0 : Math.min(160, km / hours);
  }

  await VehiclePosition.create({ vehicle_id: vehicle._id, sensor_id: sensorId, route_id: onRoute ? route._id : null,
    location: { type: 'Point', coordinates: [fix.lng, fix.lat] }, speed_kmh: speed, accuracy_m: fix.accuracy, satellites: fix.satellites,
    hdop: fix.hdop, heading: fix.heading, source, recorded_at: at, received_at: new Date(),
    expires_at: new Date(Date.now() + Number(settings.gps_retention_days) * 86400_000) });

  if (onRoute) {
    const step = trackStep(route.track_last, { ...fix, at });
    if (step.anchor) {
      // Conditional on the old anchor, so two concurrent uploads cannot count the same leg twice.
      await Route.updateOne({ _id: route._id, 'track_last.at': route.track_last?.at ?? null },
        { $set: { track_last: step.anchor }, $inc: { actual_distance_km: step.km, gps_points: 1 }, $addToSet: { track_sources: source } });
    }
  }

  if (outranked || !newer) return { history_only: true };

  const before = vehicleState(vehicle, settings).status;
  const moving = (speed ?? 0) >= Number(settings.moving_speed_kmh);
  const set = { last_lat: fix.lat, last_lng: fix.lng, last_location_at: at, location_source: source, last_fix: true, last_seen_at: new Date(),
    last_speed_kmh: speed == null ? null : round(speed, 1), last_accuracy_m: fix.accuracy ?? null, last_satellites: fix.satellites ?? null,
    last_hdop: fix.hdop ?? null, last_heading: fix.heading ?? null };
  if (moving || !vehicle.last_moved_at) set.last_moved_at = at;
  await Vehicle.updateOne({ _id: vehicle._id }, set);
  const now = { ...vehicle, ...set };
  const payload = livePayload(now, settings, { route_id: route ? id(route._id) : null });
  sockets.broadcast('vehicle:update', payload);
  if (payload.status !== before) sockets.broadcast('vehicle:status', { id: payload.id, status: payload.status, fix_status: payload.fix_status });
  await alertService.resolveForVehicle(vehicle._id, moving ? ['gps_offline', 'route_problem'] : ['gps_offline']);
  return { status: payload.status };
}

/** Tracker is online but has no satellite fix: keep the last known position and say so. */
async function recordNoFix(vehicle, satellites) {
  const settings = await getSettings();
  const set = { last_fix: false, last_seen_at: new Date(), last_satellites: satellites ?? null };
  await Vehicle.updateOne({ _id: vehicle._id }, set);
  sockets.broadcast('vehicle:status', { id: id(vehicle._id), ...vehicleState({ ...vehicle, ...set }, settings) });
}

function progress(stops) {
  const total = stops.length;
  const completed = stops.filter((s) => s.status === 'collected').length;
  const failed = stops.filter((s) => s.status === 'failed').length;
  return { total, completed, failed, pending: total - completed - failed, percent: total ? Math.round(((completed + failed) / total) * 100) : 0 };
}

/** Everything the tracking page needs about every vehicle that is not retired. */
async function fleet() {
  const settings = await getSettings();
  const vehicles = await Vehicle.find({ status: { $ne: 'inactive' } }).sort({ reg_number: 1 }).lean();
  const ids = vehicles.map((v) => v._id);
  const [routes, trackers, assigned] = await Promise.all([
    Route.find({ vehicle_id: { $in: ids }, status: { $in: ['assigned', 'in_progress'] } }).sort({ created_at: -1 }).lean(),
    Sensor.find({ vehicle_id: { $in: ids }, device_type: 'gps_tracker' }).lean(),
    Employee.find({ vehicle_id: { $in: ids } }).lean(),
  ]);
  const emps = await Employee.find({ _id: { $in: routes.map((r) => r.employee_id).filter(Boolean) } }).lean();
  const everyone = [...assigned, ...emps];
  const users = new Map((await User.find({ _id: { $in: everyone.map((e) => e.user_id) } }).select('full_name').lean()).map((u) => [id(u._id), u.full_name]));
  return vehicles.map((v) => {
    const mine = routes.filter((r) => id(r.vehicle_id) === id(v._id));
    const route = mine.find((r) => r.status === 'in_progress') || mine[0];
    const driver = (route && everyone.find((e) => id(e._id) === id(route.employee_id))) || assigned.find((e) => id(e.vehicle_id) === id(v._id));
    const t = trackers.find((x) => id(x.vehicle_id) === id(v._id));
    return livePayload(v, settings, {
      vehicle_type: v.vehicle_type, admin_status: v.status, driver_name: driver ? users.get(id(driver.user_id)) || null : null,
      device_id: t?.device_id || null, device_simulated: t ? !!t.is_simulated : null, battery_pct: t?.last_battery_pct ?? null,
      route: route ? { id: id(route._id), name: route.name, status: route.status, ...progress(route.stops) } : null,
    });
  });
}

/** Keep at most `max` points, always including the newest. */
const thin = (rows, max) => (rows.length <= max ? rows : rows.filter((_, i) => i % Math.ceil(rows.length / max) === 0 || i === rows.length - 1));

async function routeTracking(route) {
  const settings = await getSettings();
  const depot = { lat: Number(settings.depot_lat), lng: Number(settings.depot_lng) };
  const [bins, vehicle, rows] = await Promise.all([
    Bin.find({ _id: { $in: route.stops.map((s) => s.bin_id) } }).lean(),
    route.vehicle_id ? Vehicle.findById(route.vehicle_id).lean() : null,
    VehiclePosition.find({ route_id: route._id }).sort({ recorded_at: 1 }).limit(20000).lean(),
  ]);
  const bm = new Map(bins.map((b) => [id(b._id), b]));
  const stops = [...route.stops].sort((a, b) => a.stop_order - b.stop_order).map((s) => {
    const b = bm.get(id(s.bin_id)) || {};
    return { id: id(s._id), order: s.stop_order, status: s.status, bin_id: id(s.bin_id), name: b.name, bin_code: b.bin_code, lat: b.latitude, lng: b.longitude };
  });
  const pending = stops.filter((s) => s.status === 'pending' && s.lat != null);

  let remaining = null;
  if (['assigned', 'in_progress'].includes(route.status)) {
    const start = route.status === 'in_progress' && vehicle?.last_lat != null ? { lat: vehicle.last_lat, lng: vehicle.last_lng } : depot;
    const points = [start, ...pending, depot];
    const road = await routing.route(points);
    let straight = 0;
    for (let i = 1; i < points.length; i++) straight += haversine(points[i - 1], points[i]);
    remaining = road ? { km: round(road.distance_km), duration_min: Math.round(road.duration_min), method: 'osrm-road-estimate', geometry: road.geometry }
      : { km: round(straight * Number(settings.road_factor)), duration_min: null, method: 'straight-line-estimate', geometry: points.map((p) => [p.lat, p.lng]) };
  }
  return {
    id: id(route._id), name: route.name, status: route.status, vehicle_id: id(route.vehicle_id), started_at: route.started_at || null, completed_at: route.completed_at || null,
    progress: progress(route.stops), stops,
    planned_distance_km: route.total_distance_km ?? null,
    actual_distance_km: round(route.actual_distance_km || 0), gps_points: route.gps_points || 0, sources: route.track_sources || [],
    remaining,
    path: thin(rows, 1500).map((p) => ({ lat: p.location.coordinates[1], lng: p.location.coordinates[0], at: p.recorded_at, source: p.source })),
  };
}
module.exports = { recordPosition, recordNoFix, fleet, routeTracking, progress, livePayload };

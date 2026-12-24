const { Vehicle, VehiclePosition, Route } = require('../models');
const { HttpError, asyncHandler, ok } = require('../utils/errors');
const { checkFix } = require('../utils/gps');
const tracking = require('../services/trackingService');
const devices = require('../services/deviceService');
const geocode = require('../services/geocodeService');
const weather = require('../services/weatherService');

/** POST /iot/vehicle-location (device authenticated). */
exports.ingest = asyncHandler(async (req, res) => {
  const p = req.body, sensor = req.sensor;
  if (!sensor.vehicle_id) throw new HttpError(409, 'Tracker is not assigned to a vehicle');
  const vehicle = await Vehicle.findById(sensor.vehicle_id).lean();
  if (!vehicle || vehicle.status === 'inactive') throw new HttpError(409, 'Assigned vehicle is inactive or missing');
  if (p.vehicleId && p.vehicleId !== vehicle.reg_number && p.vehicleId !== String(vehicle._id)) throw new HttpError(403, 'This tracker is not assigned to that vehicle');
  await devices.touch(sensor, p);
  const source = sensor.is_simulated ? 'simulated' : 'hardware'; // decided by the server's device record, never by the payload
  if (!p.fix) { await tracking.recordNoFix(vehicle, p.satellites); return ok(res, { accepted: true, fix: false, source }, 201); }
  const check = checkFix(p);
  if (check.error) { await devices.logEvent(sensor._id, 'rejected_reading', check.error); throw new HttpError(422, check.error); }
  const out = await tracking.recordPosition({ vehicle, source, sensorId: sensor._id,
    fix: { lat: p.latitude, lng: p.longitude, at: check.at, speed: p.speed, accuracy: p.accuracy, satellites: p.satellites, hdop: p.hdop, heading: p.heading } });
  return ok(res, { accepted: true, source, ...out }, 201);
});

exports.fleet = asyncHandler(async (_req, res) => ok(res, await tracking.fleet()));

exports.history = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1), size = Math.min(1000, Math.max(1, Number(req.query.size) || 500));
  const to = req.query.to ? new Date(String(req.query.to)) : new Date();
  const from = req.query.from ? new Date(String(req.query.from)) : new Date(to.getTime() - Math.min(Number(req.query.hours) || 8, 24 * 90) * 3600_000);
  if (Number.isNaN(+from) || Number.isNaN(+to)) throw new HttpError(422, 'from/to must be ISO dates');
  const f = { vehicle_id: req.params.id, recorded_at: { $gte: from, $lte: to } };
  const [total, rows] = await Promise.all([VehiclePosition.countDocuments(f), VehiclePosition.find(f).sort({ recorded_at: -1 }).skip((page - 1) * size).limit(size).lean()]);
  ok(res, { total, page, size, items: rows.map((r) => ({ lat: r.location.coordinates[1], lng: r.location.coordinates[0], recorded_at: r.recorded_at,
    speed_kmh: r.speed_kmh ?? null, accuracy_m: r.accuracy_m ?? null, satellites: r.satellites ?? null, source: r.source, route_id: r.route_id })) });
});

exports.today = asyncHandler(async (req, res) => ok(res, await tracking.todaySummary(req.params.id)));

exports.routeTracking = asyncHandler(async (req, res) => {
  const route = await Route.findById(req.params.id).lean();
  if (!route || (req.user.role === 'employee' && String(route.employee_id) !== String(req.user.employee_id))) throw new HttpError(404, 'Route not found');
  ok(res, await tracking.routeTracking(route));
});

exports.geoSearch = asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3 || q.length > 200) throw new HttpError(422, 'Enter 3 to 200 characters');
  ok(res, await geocode.search(q));
});
exports.geoReverse = asyncHandler(async (req, res) => {
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) throw new HttpError(422, 'lat and lng are required');
  ok(res, await geocode.reverse(lat, lng));
});
exports.weather = asyncHandler(async (_req, res) => ok(res, await weather.forecast()));

const bcrypt = require('bcryptjs');
const { User, Employee, Vehicle, Route, Bin, WasteCollection, MaintenanceLog, AuditLog } = require('../models');
const { HttpError, asyncHandler, ok, idOrNull } = require('../utils/errors');
const alertService = require('../services/alertService');
const sockets = require('../sockets');
const { hasPermission } = require('../middleware/auth');

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------- Employees ----------------
async function empView(emps) {
  const users = await User.find({ _id: { $in: emps.map((e) => e.user_id) } }).lean();
  const vehicles = await Vehicle.find({ _id: { $in: emps.map((e) => e.vehicle_id).filter(Boolean) } }).select('reg_number').lean();
  const counts = await WasteCollection.aggregate([{ $match: { employee_id: { $in: emps.map((e) => e._id) }, status: { $in: ['collected', 'failed'] } } }, { $group: { _id: { e: '$employee_id', s: '$status' }, n: { $sum: 1 } } }]);
  const um = new Map(users.map((u) => [String(u._id), u])), vm = new Map(vehicles.map((v) => [String(v._id), v]));
  const cnt = (e, s) => counts.find((c) => String(c._id.e) === String(e) && c._id.s === s)?.n || 0;
  return emps.map((e) => { const u = um.get(String(e.user_id)) || {}; return { ...e, full_name: u.full_name, email: u.email, phone: u.phone,
    reg_number: vm.get(String(e.vehicle_id))?.reg_number || null, collected_count: cnt(e._id, 'collected'), failed_count: cnt(e._id, 'failed') }; });
}
exports.empList = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1), size = Math.min(100, Number(req.query.size) || 10);
  const f = {};
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.q) {
    const re = new RegExp(esc(req.query.q), 'i');
    const ids = await User.find({ role: 'employee', $or: [{ full_name: re }, { email: re }] }).select('_id').lean();
    f.$or = [{ employee_code: re }, { user_id: { $in: ids.map((u) => u._id) } }];
  }
  const [total, emps] = await Promise.all([Employee.countDocuments(f), Employee.find(f).sort({ employee_code: 1 }).skip((page - 1) * size).limit(size).lean()]);
  ok(res, { items: await empView(emps), total, page, size });
});
exports.empGet = asyncHandler(async (req, res) => {
  const e = await Employee.findById(req.params.id).lean();
  if (!e) throw new HttpError(404, 'Employee not found');
  const hist = await WasteCollection.find({ employee_id: e._id }).sort({ created_at: -1 }).limit(20).lean();
  const bins = await Bin.find({ _id: { $in: hist.map((h) => h.bin_id) } }).select('bin_code name').lean();
  const bm = new Map(bins.map((b) => [String(b._id), b]));
  ok(res, { ...(await empView([e]))[0], history: hist.map((h) => ({ ...h, bin_code: bm.get(String(h.bin_id))?.bin_code, bin_name: bm.get(String(h.bin_id))?.name })) });
});
exports.empCreate = asyncHandler(async (req, res) => {
  const b = req.body;
  if (!b.password) throw new HttpError(422, 'Password is required for new employees');
  const u = await User.create({ email: b.email, password_hash: await bcrypt.hash(b.password, 12), role: 'employee', full_name: b.full_name, phone: b.phone || null, permissions: [], created_by: req.user.id });
  try {
    const e = await Employee.create({ user_id: u._id, employee_code: b.employee_code, address: b.address, shift: b.shift, vehicle_id: idOrNull(b.vehicle_id), status: b.status });
    ok(res, { id: e._id }, 201);
  } catch (err) { await User.deleteOne({ _id: u._id }); throw err; } // compensate: no orphan user
});
exports.empUpdate = asyncHandler(async (req, res) => {
  const b = req.body;
  const e = await Employee.findByIdAndUpdate(req.params.id, { employee_code: b.employee_code, address: b.address, shift: b.shift, vehicle_id: idOrNull(b.vehicle_id), status: b.status }, { new: true });
  if (!e) throw new HttpError(404, 'Employee not found');
  const set = { full_name: b.full_name, email: b.email, phone: b.phone || null, is_active: b.status !== 'inactive' };
  if (b.password) set.password_hash = await bcrypt.hash(b.password, 12);
  await User.updateOne({ _id: e.user_id }, set, { runValidators: true });
  ok(res, { message: 'Employee updated' });
});
exports.empDeactivate = asyncHandler(async (req, res) => {
  const e = await Employee.findByIdAndUpdate(req.params.id, { status: 'inactive' });
  if (!e) throw new HttpError(404, 'Employee not found');
  await User.updateOne({ _id: e.user_id }, { is_active: false });
  ok(res, { message: 'Employee deactivated' });
});

// ---------------- Vehicles ----------------
async function vehView(vs) {
  const emps = await Employee.find({ vehicle_id: { $in: vs.map((v) => v._id) } }).lean();
  const users = await User.find({ _id: { $in: emps.map((e) => e.user_id) } }).select('full_name').lean();
  const um = new Map(users.map((u) => [String(u._id), u.full_name]));
  const routes = await Route.aggregate([{ $match: { vehicle_id: { $in: vs.map((v) => v._id) } } }, { $group: { _id: '$vehicle_id', n: { $sum: 1 } } }]);
  return vs.map((v) => { const e = emps.find((x) => String(x.vehicle_id) === String(v._id)); return { ...v, driver_name: e ? um.get(String(e.user_id)) || null : null, route_count: routes.find((r) => String(r._id) === String(v._id))?.n || 0 }; });
}
exports.vehList = asyncHandler(async (req, res) => {
  const f = req.query.status ? { status: String(req.query.status) } : {};
  ok(res, await vehView(await Vehicle.find(f).sort({ reg_number: 1 }).lean()));
});
exports.vehGet = asyncHandler(async (req, res) => {
  const v = await Vehicle.findById(req.params.id).lean();
  if (!v) throw new HttpError(404, 'Vehicle not found');
  const history = await Route.find({ vehicle_id: v._id }).sort({ created_at: -1 }).limit(20).select('name status total_distance_km created_at completed_at').lean();
  ok(res, { ...(await vehView([v]))[0], history });
});
exports.vehCreate = asyncHandler(async (req, res) => {
  const b = req.body;
  ok(res, await Vehicle.create({ reg_number: b.reg_number, vehicle_type: b.vehicle_type, capacity_liters: b.capacity_liters, status: b.status, notes: b.notes }), 201);
});
exports.vehUpdate = asyncHandler(async (req, res) => {
  const b = req.body;
  const v = await Vehicle.findByIdAndUpdate(req.params.id, { reg_number: b.reg_number, vehicle_type: b.vehicle_type, capacity_liters: b.capacity_liters, status: b.status, notes: b.notes }, { new: true }).lean();
  if (!v) throw new HttpError(404, 'Vehicle not found');
  if (['maintenance', 'inactive'].includes(b.status)) await alertService.raise({ type: 'vehicle_unavailable', vehicleId: v._id, message: `Vehicle ${v.reg_number} is now ${b.status}.` });
  ok(res, v);
});
exports.vehDeactivate = asyncHandler(async (req, res) => {
  if (!(await Vehicle.findByIdAndUpdate(req.params.id, { status: 'inactive' }))) throw new HttpError(404, 'Vehicle not found');
  ok(res, { message: 'Vehicle deactivated' });
});
/** Real GPS fix (driver's phone browser or tracker hardware). */
exports.vehLocation = asyncHandler(async (req, res) => {
  const vid = req.params.id;
  if (req.user.role === 'employee') {
    const e = await Employee.findById(req.user.employee_id).select('vehicle_id').lean();
    if (!e || String(e.vehicle_id) !== String(vid)) throw new HttpError(403, 'You can only report your own vehicle location');
  } else if (!hasPermission(req.user, 'vehicles.manage')) throw new HttpError(403, 'Your account cannot set vehicle positions');
  const r = await Vehicle.findByIdAndUpdate(vid, { last_lat: req.body.latitude, last_lng: req.body.longitude, last_location_at: new Date(), location_source: 'gps' });
  if (!r) throw new HttpError(404, 'Vehicle not found');
  sockets.broadcast('vehicle:update', { id: String(vid), lat: req.body.latitude, lng: req.body.longitude, source: 'gps' });
  ok(res, { message: 'Location saved' });
});
/** Explicitly labelled simulation: moves the vehicle to its next pending stop. */
exports.vehSimulate = asyncHandler(async (req, res) => {
  const r = await Route.findOne({ vehicle_id: req.params.id, status: { $in: ['assigned', 'in_progress'] } }).sort({ _id: 1 }).lean();
  const stop = r?.stops.filter((s) => s.status === 'pending').sort((a, b) => a.stop_order - b.stop_order)[0];
  if (!stop) throw new HttpError(409, 'Vehicle has no pending stops to simulate');
  const bin = await Bin.findById(stop.bin_id).lean();
  const lat = bin.latitude + (Math.random() - 0.5) * 0.0006, lng = bin.longitude + (Math.random() - 0.5) * 0.0006;
  await Vehicle.updateOne({ _id: req.params.id }, { last_lat: lat, last_lng: lng, last_location_at: new Date(), location_source: 'simulated' });
  sockets.broadcast('vehicle:update', { id: String(req.params.id), lat, lng, source: 'simulated' });
  ok(res, { lat, lng, source: 'simulated' });
});

// ---------------- Vehicle maintenance history ----------------
exports.maintList = asyncHandler(async (req, res) => {
  const rows = await MaintenanceLog.find({ vehicle_id: req.params.id }).sort({ performed_on: -1, created_at: -1 }).limit(100).lean();
  const users = await User.find({ _id: { $in: rows.map((r) => r.created_by).filter(Boolean) } }).select('full_name').lean();
  const um = new Map(users.map((u) => [String(u._id), u.full_name]));
  ok(res, rows.map((r) => ({ ...r, recorded_by: um.get(String(r.created_by)) || null })));
});
exports.maintCreate = asyncHandler(async (req, res) => {
  const v = await Vehicle.findById(req.params.id).lean();
  if (!v) throw new HttpError(404, 'Vehicle not found');
  const b = req.body;
  const log = await MaintenanceLog.create({ vehicle_id: v._id, kind: b.kind, description: b.description, cost: b.cost || 0, performed_on: b.performed_on, next_due_on: b.next_due_on || undefined, created_by: req.user.id });
  if (b.set_status) { await Vehicle.updateOne({ _id: v._id }, { status: b.set_status }); if (b.set_status === 'maintenance') await alertService.raise({ type: 'vehicle_unavailable', vehicleId: v._id, message: `Vehicle ${v.reg_number} is now in maintenance.` }); }
  await AuditLog.create({ user_id: req.user.id, action: 'vehicle.maintenance', entity: 'vehicle', entity_id: String(v._id), detail: { kind: b.kind } });
  ok(res, log, 201);
});

const { Route, Vehicle, Employee, User, Bin, WasteCollection, Schedule, TimeSlot, Alert, Notification, AiPrediction, Setting, AuditLog } = require('../models');
const { HttpError, asyncHandler, ok, idOrNull } = require('../utils/errors');
const routeService = require('../services/routeService');
const alertService = require('../services/alertService');
const predictionService = require('../services/predictionService');
const ai = require('../services/aiClient');
const sockets = require('../sockets');
const { getSettings, DEFAULTS } = require('../utils/settings');

const byId = (rows) => new Map(rows.map((r) => [String(r._id), r]));

// ---------------- Routes ----------------
exports.routeList = asyncHandler(async (req, res) => {
  const f = {};
  if (req.user.role === 'employee') { f.employee_id = req.user.employee_id; f.status = { $ne: 'draft' }; }
  if (req.query.status) f.status = String(req.query.status);
  ok(res, await routeService.hydrate(await Route.find(f).sort({ created_at: -1 }).limit(100).lean()));
});
exports.routeGet = asyncHandler(async (req, res) => {
  const r = await Route.findById(req.params.id).lean();
  if (!r || (req.user.role === 'employee' && String(r.employee_id) !== String(req.user.employee_id))) throw new HttpError(404, 'Route not found');
  ok(res, await routeService.hydrate(r));
});
exports.routeGenerate = asyncHandler(async (req, res) => {
  ok(res, await routeService.generate({ minLevel: req.body.min_level, predictHours: req.body.include_predicted_hours, vehicleIds: req.body.vehicle_ids, userId: req.user.id }), 201);
});
exports.routeAssign = asyncHandler(async (req, res) => {
  const { vehicle_id, employee_id } = req.body;
  const r = await Route.findById(req.params.id);
  if (!r) throw new HttpError(404, 'Route not found');
  if (['in_progress', 'completed'].includes(r.status)) throw new HttpError(409, `A ${r.status} route cannot be reassigned`);
  if (!(await Employee.exists({ _id: employee_id, status: 'active' }))) throw new HttpError(409, 'Employee is not active');
  if (!(await Vehicle.exists({ _id: vehicle_id, status: { $in: ['available', 'assigned'] } }))) throw new HttpError(409, 'Vehicle is not available');
  r.vehicle_id = vehicle_id; r.employee_id = employee_id; r.status = 'assigned';
  await r.save();
  await Vehicle.updateOne({ _id: vehicle_id }, { status: 'assigned' });
  await WasteCollection.deleteMany({ route_id: r._id, status: 'assigned' });
  const bins = byId(await Bin.find({ _id: { $in: r.stops.map((s) => s.bin_id) } }).select('waste_level').lean());
  await WasteCollection.insertMany(r.stops.filter((s) => s.status === 'pending').map((s) => ({
    bin_id: s.bin_id, employee_id, vehicle_id, route_id: r._id, route_stop_id: s._id, status: 'assigned', level_before: bins.get(String(s.bin_id))?.waste_level ?? null })));
  sockets.emit('employees', 'route:assigned', { route_id: String(r._id), employee_id: String(employee_id) });
  ok(res, { message: 'Route assigned' });
});
exports.routeDelete = asyncHandler(async (req, res) => {
  const r = await Route.findOneAndDelete({ _id: req.params.id, status: { $in: ['draft', 'assigned', 'cancelled'] } });
  if (!r) throw new HttpError(409, 'Only draft or assigned routes can be deleted');
  await WasteCollection.deleteMany({ route_id: r._id, status: { $in: ['assigned', 'pending'] } });
  ok(res, { message: 'Route deleted' });
});
exports.routeStart = asyncHandler(async (req, res) => {
  const r = await Route.findOneAndUpdate({ _id: req.params.id, employee_id: req.user.employee_id, status: 'assigned' }, { status: 'in_progress', started_at: new Date() });
  if (!r) throw new HttpError(409, 'Route not found or not ready to start');
  await Vehicle.updateOne({ _id: r.vehicle_id }, { status: 'on_route', last_moved_at: new Date() });
  sockets.emit('admins', 'route:updated', { id: String(r._id), status: 'in_progress', vehicle_id: String(r.vehicle_id) });
  await WasteCollection.updateMany({ route_id: r._id, status: 'assigned' }, { status: 'in_progress' });
  sockets.emit('admins', 'collection:update', { route_id: String(r._id) });
  ok(res, { message: 'Route started' });
});
exports.stopUpdate = asyncHandler(async (req, res) => {
  const { status, notes } = req.body;
  // Atomic: only a pending stop of this driver's in-progress route can change (prevents double submits).
  const route = await Route.findOneAndUpdate(
    { _id: req.params.id, employee_id: req.user.employee_id, status: 'in_progress', stops: { $elemMatch: { _id: req.params.stopId, status: 'pending' } } },
    { $set: { 'stops.$.status': status } }, { new: true });
  if (!route) {
    const r = await Route.findOne({ _id: req.params.id, employee_id: req.user.employee_id }).lean();
    if (!r) throw new HttpError(404, 'Stop not found');
    throw new HttpError(409, r.status !== 'in_progress' ? 'Start the route before updating stops' : 'Stop already updated');
  }
  const stop = route.stops.id(req.params.stopId);
  await WasteCollection.updateOne({ route_stop_id: stop._id }, { status, collected_at: new Date(), notes: notes || null });
  if (status === 'collected') {
    await Bin.updateOne({ _id: stop.bin_id }, { last_collected_at: new Date() });
    await alertService.resolveForBin(stop.bin_id, ['warning', 'full', 'critical', 'collection_overdue']);
  }
  if (status === 'failed' && route.vehicle_id) {
    const bin = await Bin.findById(stop.bin_id).lean();
    await alertService.raise({ type: 'route_problem', vehicleId: route.vehicle_id, message: `Collection failed at ${bin?.name || 'a stop'} on "${route.name}". ${notes || ''}`.trim() });
  }
  const done = route.stops.every((s) => s.status !== 'pending');
  if (done) {
    await Route.updateOne({ _id: route._id }, { status: 'completed', completed_at: new Date() });
    await Vehicle.updateOne({ _id: route.vehicle_id, status: 'on_route' }, { status: 'available' });
  }
  const update = { id: String(route._id), status: done ? 'completed' : 'in_progress', vehicle_id: String(route.vehicle_id), stop_id: String(stop._id), stop_status: status };
  sockets.emit('admins', 'route:updated', update);
  sockets.emitTo(`employee:${route.employee_id}`, 'route:updated', update);
  sockets.emit('admins', 'collection:update', { bin_id: String(stop.bin_id), status });
  ok(res, { bin_id: stop.bin_id, route_done: done });
});

// ---------------- Collections ----------------
async function collView(rows) {
  const bins = byId(await Bin.find({ _id: { $in: rows.map((r) => r.bin_id) } }).select('bin_code name location_text latitude longitude').lean());
  const emps = await Employee.find({ _id: { $in: rows.map((r) => r.employee_id).filter(Boolean) } }).select('user_id').lean();
  const users = byId(await User.find({ _id: { $in: emps.map((e) => e.user_id) } }).select('full_name').lean());
  const em = new Map(emps.map((e) => [String(e._id), users.get(String(e.user_id))?.full_name]));
  const vehs = byId(await Vehicle.find({ _id: { $in: rows.map((r) => r.vehicle_id).filter(Boolean) } }).select('reg_number').lean());
  return rows.map((r) => { const b = bins.get(String(r.bin_id)) || {}; return { ...r, bin_code: b.bin_code, bin_name: b.name, location_text: b.location_text,
    latitude: b.latitude, longitude: b.longitude, employee_name: em.get(String(r.employee_id)) || null, reg_number: vehs.get(String(r.vehicle_id))?.reg_number || null }; });
}
exports.collList = asyncHandler(async (req, res) => {
  const f = {};
  const isDriver = req.user.role === 'employee';
  if (isDriver) f.employee_id = req.user.employee_id;
  for (const k of ['status', 'bin_id', 'employee_id']) if (req.query[k] && (k === 'status' || !isDriver)) f[k] = String(req.query[k]);
  if (req.query.from || req.query.to) {
    f.created_at = {};
    if (req.query.from) f.created_at.$gte = new Date(String(req.query.from));
    if (req.query.to) f.created_at.$lt = new Date(new Date(String(req.query.to)).getTime() + 86400_000);
  }
  ok(res, await collView(await WasteCollection.find(f).sort({ created_at: -1 }).limit(300).lean()));
});
exports.reportIssue = asyncHandler(async (req, res) => {
  const { bin_id, issue, notes } = req.body;
  const bin = await Bin.findById(bin_id).lean();
  if (!bin) throw new HttpError(404, 'Bin not found');
  await WasteCollection.create({ bin_id, employee_id: req.user.employee_id, status: 'failed', level_before: bin.waste_level, notes: `Issue: ${issue}. ${notes || ''}`, collected_at: new Date() });
  ok(res, await alertService.raise({ type: 'bin_issue', binId: bin._id, level: bin.waste_level, message: `${req.user.full_name} reported ${bin.name} as ${issue}. ${notes || ''}`.trim() }), 201);
});
/** Admin/supervisor creates a one-off task (not part of an optimised route). */
exports.collCreate = asyncHandler(async (req, res) => {
  const b = req.body;
  const bin = await Bin.findOne({ _id: b.bin_id, is_active: true }).lean();
  if (!bin) throw new HttpError(404, 'Bin not found or inactive');
  const emp = b.employee_id ? await Employee.findOne({ _id: b.employee_id, status: 'active' }).lean() : null;
  if (b.employee_id && !emp) throw new HttpError(409, 'Employee is not active');
  const doc = await WasteCollection.create({ bin_id: bin._id, employee_id: emp?._id, vehicle_id: idOrNull(b.vehicle_id) || emp?.vehicle_id || undefined,
    status: emp ? 'assigned' : 'pending', level_before: bin.waste_level, scheduled_for: b.scheduled_for || undefined, notes: b.notes || undefined });
  if (emp) sockets.emit('employees', 'route:assigned', { employee_id: String(emp._id) });
  ok(res, doc, 201);
});
/** Reschedule an open task: the original is closed as 'rescheduled' and a fresh task is created for the new date. */
exports.collReschedule = asyncHandler(async (req, res) => {
  const c = await WasteCollection.findOneAndUpdate({ _id: req.params.id, status: { $in: ['pending', 'assigned', 'in_progress'] }, route_id: null },
    { status: 'rescheduled', rescheduled_to: req.body.date, notes: req.body.notes || undefined }, { new: true }).lean();
  if (!c) throw new HttpError(409, 'Only open one-off tasks can be rescheduled (route stops are rescheduled by regenerating routes)');
  const next = await WasteCollection.create({ bin_id: c.bin_id, employee_id: c.employee_id, vehicle_id: c.vehicle_id, status: c.employee_id ? 'assigned' : 'pending', scheduled_for: req.body.date, level_before: c.level_before, notes: `Rescheduled from ${String(c._id)}` });
  ok(res, next, 201);
});
/** Driver completes a one-off (route-less) task. */
exports.collComplete = asyncHandler(async (req, res) => {
  const c = await WasteCollection.findOneAndUpdate({ _id: req.params.id, employee_id: req.user.employee_id, route_id: null, status: { $in: ['assigned', 'in_progress'] } },
    { status: req.body.status, collected_at: new Date(), notes: req.body.notes || undefined }, { new: true }).lean();
  if (!c) throw new HttpError(404, 'Task not found or already completed');
  if (req.body.status === 'collected') { await Bin.updateOne({ _id: c.bin_id }, { last_collected_at: new Date() }); await alertService.resolveForBin(c.bin_id, ['warning', 'full', 'critical', 'collection_overdue']); }
  sockets.emit('admins', 'collection:update', { bin_id: String(c.bin_id), status: req.body.status });
  ok(res, c);
});
exports.collCancel = asyncHandler(async (req, res) => {
  const c = await WasteCollection.findOneAndUpdate({ _id: req.params.id, status: { $in: ['pending', 'assigned'] }, route_id: null }, { status: 'failed', notes: 'Cancelled by staff', collected_at: new Date() });
  if (!c) throw new HttpError(409, 'Only open one-off tasks can be cancelled');
  ok(res, { message: 'Task cancelled' });
});

// ---------------- Schedules ----------------
async function schView(rows) {
  const slots = byId(await TimeSlot.find({ _id: { $in: rows.map((r) => r.time_slot_id).filter(Boolean) } }).lean());
  const emps = await Employee.find({ _id: { $in: rows.map((r) => r.employee_id).filter(Boolean) } }).select('user_id').lean();
  const users = byId(await User.find({ _id: { $in: emps.map((e) => e.user_id) } }).select('full_name').lean());
  const en = new Map(emps.map((e) => [String(e._id), users.get(String(e.user_id))?.full_name]));
  const vehs = byId(await Vehicle.find({ _id: { $in: rows.map((r) => r.vehicle_id).filter(Boolean) } }).select('reg_number').lean());
  const routes = byId(await Route.find({ _id: { $in: rows.map((r) => r.route_id).filter(Boolean) } }).select('name').lean());
  return rows.map((r) => { const t = slots.get(String(r.time_slot_id)); return { ...r, slot_label: t?.label || null, start_time: t?.start_time || null, end_time: t?.end_time || null,
    employee_name: en.get(String(r.employee_id)) || null, reg_number: vehs.get(String(r.vehicle_id))?.reg_number || null, route_name: routes.get(String(r.route_id))?.name || null }; });
}
exports.schList = asyncHandler(async (req, res) => {
  const f = {};
  if (req.user.role === 'employee') f.employee_id = req.user.employee_id;
  if (req.query.upcoming === 'true') f.collection_date = { $gte: new Date().toISOString().slice(0, 10) };
  const rows = await schView(await Schedule.find(f).sort({ collection_date: 1 }).lean());
  rows.sort((a, b) => (a.collection_date + (a.start_time || '99')).localeCompare(b.collection_date + (b.start_time || '99')));
  ok(res, rows);
});
const schFields = (b) => ({ collection_date: b.collection_date, time_slot_id: idOrNull(b.time_slot_id), employee_id: idOrNull(b.employee_id), vehicle_id: idOrNull(b.vehicle_id), route_id: idOrNull(b.route_id), notes: b.notes || null });
exports.schCreate = asyncHandler(async (req, res) => ok(res, await Schedule.create(schFields(req.body)), 201));
exports.schUpdate = asyncHandler(async (req, res) => {
  const r = await Schedule.findByIdAndUpdate(req.params.id, schFields(req.body), { new: true }).lean();
  if (!r) throw new HttpError(404, 'Schedule not found');
  ok(res, r);
});
exports.schDelete = asyncHandler(async (req, res) => {
  if (!(await Schedule.findByIdAndDelete(req.params.id))) throw new HttpError(404, 'Schedule not found');
  ok(res, { message: 'Schedule deleted' });
});
exports.slotList = asyncHandler(async (_req, res) => ok(res, await TimeSlot.find().sort({ start_time: 1 }).lean()));
exports.slotCreate = asyncHandler(async (req, res) => ok(res, await TimeSlot.create({ label: req.body.label, start_time: req.body.start_time.slice(0, 5), end_time: req.body.end_time.slice(0, 5) }), 201));
/** Suggest slots from the latest predictions: bins expected to fill soonest should be collected first. */
exports.schRecommend = asyncHandler(async (_req, res) => {
  const preds = await predictionService.latestPerBin();
  const slots = await TimeSlot.find().sort({ start_time: 1 }).lean();
  const now = new Date();
  const rec = preds.filter((p) => p.hours_until_full != null && Number(p.hours_until_full) <= 12).map((p) => {
    const due = new Date(now.getTime() + Number(p.hours_until_full) * 3600_000);
    const hh = due.getHours() + due.getMinutes() / 60;
    const startH = (t) => Number(t.start_time.slice(0, 2)) + Number(t.start_time.slice(3, 5)) / 60;
    const before = slots.filter((s) => startH(s) <= hh); // latest slot that starts before the bin is predicted full
    const slot = before.length ? before[before.length - 1] : slots[0] || null;
    return { bin_id: p.bin_id, bin_code: p.bin_code, name: p.name, hours_until_full: Number(p.hours_until_full), method: p.method, confidence: p.confidence,
      suggested_date: (slot && hh < startH(slot) ? now : due).toISOString().slice(0, 10), suggested_slot: slot ? slot.label : null, suggested_slot_id: slot ? slot._id : null };
  }).sort((a, b) => a.hours_until_full - b.hours_until_full);
  ok(res, rec);
});

// ---------------- Alerts & notifications ----------------
exports.alertList = asyncHandler(async (req, res) => {
  const f = {};
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.priority) f.priority = String(req.query.priority);
  const rows = await Alert.find(f).sort({ created_at: -1 }).limit(300).lean();
  const bins = byId(await Bin.find({ _id: { $in: rows.map((a) => a.bin_id).filter(Boolean) } }).select('bin_code name location_text').lean());
  const vehs = byId(await Vehicle.find({ _id: { $in: rows.map((a) => a.vehicle_id).filter(Boolean) } }).select('reg_number').lean());
  const deliveries = await Notification.find({ alert_id: { $in: rows.map((a) => a._id) }, channel: { $ne: 'in_app' } }).select('alert_id channel status detail').lean();
  ok(res, rows.map((a) => { const b = bins.get(String(a.bin_id)); return { ...a, reg_number: vehs.get(String(a.vehicle_id))?.reg_number || null, bin_code: b?.bin_code, bin_name: b?.name, location_text: b?.location_text,
    deliveries: deliveries.filter((d) => String(d.alert_id) === String(a._id)).map((d) => ({ channel: d.channel, status: d.status, detail: d.detail })) }; }));
});
exports.alertUpdate = asyncHandler(async (req, res) => {
  const set = { status: req.body.status };
  if (req.body.status === 'resolved') set.resolved_at = new Date();
  const r = await Alert.findByIdAndUpdate(req.params.id, set, { new: true }).lean();
  if (!r) throw new HttpError(404, 'Alert not found');
  ok(res, r);
});
exports.notifList = asyncHandler(async (req, res) => {
  const rows = await Notification.find({ user_id: req.user.id, channel: 'in_app' }).sort({ created_at: -1 }).limit(100).lean();
  const alerts = byId(await Alert.find({ _id: { $in: rows.map((n) => n.alert_id) } }).lean());
  const bins = byId(await Bin.find({ _id: { $in: [...alerts.values()].map((a) => a.bin_id).filter(Boolean) } }).select('bin_code').lean());
  ok(res, rows.filter((n) => alerts.has(String(n.alert_id))).map((n) => { const a = alerts.get(String(n.alert_id)); return { id: n._id, read_at: n.read_at || null, created_at: n.created_at,
    alert_id: a._id, type: a.type, priority: a.priority, message: a.message, waste_level: a.waste_level, alert_status: a.status, bin_code: bins.get(String(a.bin_id))?.bin_code }; }));
});
exports.notifRead = asyncHandler(async (req, res) => {
  const f = { user_id: req.user.id, channel: 'in_app', read_at: null };
  if (req.params.id) f._id = req.params.id;
  await Notification.updateMany(f, { read_at: new Date() });
  ok(res, { message: 'Marked as read' });
});

// ---------------- Predictions ----------------
exports.predLatest = asyncHandler(async (_req, res) => ok(res, await predictionService.latestPerBin()));
exports.predBin = asyncHandler(async (req, res) => ok(res, await AiPrediction.find({ bin_id: req.params.binId }).sort({ created_at: -1 }).limit(50).lean()));
exports.predRefresh = asyncHandler(async (_req, res) => ok(res, await predictionService.refreshAll()));
exports.predTrain = asyncHandler(async (req, res) => ok(res, await predictionService.trainFromDb(req.body.include_simulated)));
exports.modelStatus = asyncHandler(async (_req, res) => {
  try { ok(res, { available: true, ...(await ai.status()) }); } catch (e) { ok(res, { available: false, error: e.message }); }
});

// ---------------- Settings ----------------
/** Non-sensitive settings every signed-in user needs (map depot etc.). */
exports.settingsPublic = asyncHandler(async (_req, res) => {
  const s = await getSettings();
  ok(res, { depot_name: s.depot_name, depot_lat: s.depot_lat, depot_lng: s.depot_lng });
});
exports.settingsGet = asyncHandler(async (_req, res) => ok(res, await getSettings()));
exports.settingsPut = asyncHandler(async (req, res) => {
  const entries = Object.entries(req.body).filter(([k]) => k in DEFAULTS);
  const eng = entries.find(([k]) => k === 'route_engine');
  if (eng && !['heuristic', 'ortools'].includes(eng[1])) throw new HttpError(422, 'route_engine must be "heuristic" or "ortools"');
  if (entries.length) await Setting.bulkWrite(entries.map(([key, value]) => ({ updateOne: { filter: { key }, update: { $set: { value: String(value) } }, upsert: true } })));
  await AuditLog.create({ user_id: req.user.id, action: 'settings.update', entity: 'settings', detail: Object.fromEntries(entries) });
  ok(res, await getSettings());
});

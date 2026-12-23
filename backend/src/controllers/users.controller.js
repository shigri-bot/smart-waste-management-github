const bcrypt = require('bcryptjs');
const { User, Admin, Employee, AuditLog } = require('../models');
const { HttpError, asyncHandler, ok } = require('../utils/errors');
const perms = require('../utils/permissions');
const { sendMail } = require('../services/notifyService');
const sessions = require('../services/sessionService');

const withEmpCode = async (users) => {
  const emps = await Employee.find({ user_id: { $in: users.map((u) => u._id) } }).select('user_id employee_code').lean();
  const m = new Map(emps.map((e) => [String(e.user_id), e.employee_code]));
  return users.map((u) => ({ ...u, employee_code: m.get(String(u._id)) || null, effective_permissions: perms.effective(u) }));
};
const view = async (id) => {
  const u = await User.findById(id).lean();
  if (!u) throw new HttpError(404, 'User not found');
  return (await withEmpCode([u]))[0];
};
const audit = (actor, action, target, detail) => AuditLog.create({ user_id: actor.id, action, entity: 'user', entity_id: String(target), detail: detail || {} });
const permsFor = (role, given) => (role === 'admin' || role === 'employee' ? [] : perms.normalize(given ?? perms.ROLE_PRESETS[role]));

/** Only administrators may create, edit, promote or disable other administrators. */
function guardAdminTouch(actor, target, newRole) {
  if (actor.role !== 'admin' && (target?.role === 'admin' || newRole === 'admin')) throw new HttpError(403, 'Only an administrator can manage administrator accounts');
}
const otherActiveAdmins = (exceptId) => User.countDocuments({ role: 'admin', is_active: true, approval_status: 'approved', _id: { $ne: exceptId } });
async function syncRoleTables(userId, role) {
  if (role === 'admin') await Admin.updateOne({ user_id: userId }, { $setOnInsert: { department: 'Operations' } }, { upsert: true }); else await Admin.deleteOne({ user_id: userId });
  if (role === 'employee') await Employee.updateOne({ user_id: userId }, { $setOnInsert: { employee_code: `EMP-${String(userId).slice(-6).toUpperCase()}` } }, { upsert: true });
}

exports.catalog = (_req, res) => ok(res, { catalog: perms.CATALOG, presets: perms.ROLE_PRESETS, roles: perms.ROLES.map((r) => ({ value: r, label: perms.ROLE_LABEL[r] })) });

exports.list = asyncHandler(async (req, res) => {
  const f = {};
  if (req.query.approval) f.approval_status = String(req.query.approval);
  if (req.query.role) f.role = String(req.query.role);
  if (req.query.q) { const re = new RegExp(String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); f.$or = [{ full_name: re }, { email: re }]; }
  const users = await User.find(f).sort({ created_at: -1 }).limit(500).lean();
  users.sort((a, b) => (b.approval_status === 'pending') - (a.approval_status === 'pending'));
  ok(res, await withEmpCode(users));
});

exports.create = asyncHandler(async (req, res) => {
  const b = req.body;
  guardAdminTouch(req.user, null, b.role);
  const u = await User.create({ email: b.email, password_hash: await bcrypt.hash(b.password, 12), role: b.role, full_name: b.full_name, phone: b.phone || null,
    permissions: permsFor(b.role, b.permissions), created_by: req.user.id });
  await syncRoleTables(u._id, b.role);
  await audit(req.user, 'user.create', u._id, { role: b.role });
  ok(res, await view(u._id), 201);
});

exports.update = asyncHandler(async (req, res) => {
  const b = req.body; const id = req.params.id;
  const t = await User.findById(id).lean();
  if (!t) throw new HttpError(404, 'User not found');
  if (t.approval_status !== 'approved') throw new HttpError(409, 'Approve or reject this access request first');
  guardAdminTouch(req.user, t, b.role);
  const newRole = b.role ?? t.role;
  if ((newRole === 'employee') !== (t.role === 'employee')) throw new HttpError(422, 'A driver account cannot be converted to a staff role (or the reverse). Create a new account instead.');
  const active = b.is_active ?? t.is_active;
  if (id === req.user.id && (newRole !== t.role || active === false || b.permissions)) throw new HttpError(409, 'You cannot change your own role, permissions or active state');
  if (t.role === 'admin' && (newRole !== 'admin' || active === false) && (await otherActiveAdmins(t._id)) === 0) throw new HttpError(409, 'At least one active administrator must remain');
  const newPerms = b.role && !b.permissions ? permsFor(newRole) : permsFor(newRole, b.permissions ?? t.permissions);
  const set = { role: newRole, permissions: newPerms, is_active: active };
  if (b.full_name) set.full_name = b.full_name;
  if (b.phone !== undefined) set.phone = b.phone || null;
  await User.updateOne({ _id: id }, set);
  if (t.role === 'employee') await Employee.updateOne({ user_id: id, status: { $ne: 'on_leave' } }, { status: active ? 'active' : 'inactive' });
  await syncRoleTables(t._id, newRole);
  if (active === false || newRole !== t.role) await sessions.revokeAll(t._id);
  await require('../sockets').refreshUser(id);
  await audit(req.user, 'user.update', id, { from: { role: t.role, permissions: t.permissions, is_active: t.is_active }, to: { role: newRole, permissions: newPerms, is_active: active } });
  ok(res, await view(id));
});

exports.approve = asyncHandler(async (req, res) => {
  const id = req.params.id; const { role } = req.body;
  guardAdminTouch(req.user, null, role);
  const t = await User.findOneAndUpdate({ _id: id, approval_status: 'pending' }, { approval_status: 'approved', is_active: true, role, permissions: permsFor(role, req.body.permissions) }, { new: false }).lean();
  if (!t) throw new HttpError(409, 'This request is no longer pending');
  await syncRoleTables(t._id, role);
  await audit(req.user, 'user.approve', id, { role });
  sendMail(t.email, 'Your Smart Waste access was approved', `Hello ${t.full_name}, your account is approved. You can now sign in.`).catch(() => {});
  ok(res, await view(id));
});

exports.reject = asyncHandler(async (req, res) => {
  const r = await User.findOneAndUpdate({ _id: req.params.id, approval_status: 'pending' }, { approval_status: 'rejected', is_active: false });
  if (!r) throw new HttpError(409, 'No pending request with this id');
  await audit(req.user, 'user.reject', req.params.id);
  ok(res, { message: 'Request rejected' });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  const t = await User.findById(req.params.id).select('role').lean();
  if (!t) throw new HttpError(404, 'User not found');
  guardAdminTouch(req.user, t);
  await User.updateOne({ _id: t._id }, { password_hash: await bcrypt.hash(req.body.password, 12), $unset: { reset_token_hash: 1, reset_expires: 1 } });
  await sessions.revokeAll(t._id);
  await audit(req.user, 'user.password_reset', t._id);
  ok(res, { message: 'Password set. Ask the user to change it after signing in.' });
});

/** Audit trail viewer. Filters: action prefix, actor. Paginated. */
exports.auditLog = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1), size = Math.min(100, Number(req.query.size) || 25);
  const f = {};
  if (req.query.action) f.action = new RegExp(`^${String(req.query.action).replace(/[^\w.]/g, '')}`);
  const [total, rows] = await Promise.all([AuditLog.countDocuments(f), AuditLog.find(f).sort({ created_at: -1 }).skip((page - 1) * size).limit(size).lean()]);
  const actors = await User.find({ _id: { $in: rows.map((r) => r.user_id).filter(Boolean) } }).select('full_name email').lean();
  const am = new Map(actors.map((a) => [String(a._id), a]));
  const targets = await User.find({ _id: { $in: rows.filter((r) => r.entity === 'user' && r.entity_id).map((r) => r.entity_id) } }).select('full_name').lean();
  const tm = new Map(targets.map((a) => [String(a._id), a.full_name]));
  ok(res, { total, page, size, items: rows.map((r) => ({ ...r, actor_name: am.get(String(r.user_id))?.full_name || 'System', target_name: tm.get(r.entity_id) || null })) });
});

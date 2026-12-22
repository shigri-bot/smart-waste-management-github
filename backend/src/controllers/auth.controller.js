const bcrypt = require('bcryptjs');
const { User, Employee, Alert } = require('../models');
const { signToken } = require('../middleware/auth');
const { HttpError, asyncHandler, ok } = require('../utils/errors');
const { randomKey, sha256 } = require('../utils/crypto');
const { sendMail } = require('../services/notifyService');
const cfg = require('../config/env');
const perms = require('../utils/permissions');
const sessions = require('../services/sessionService');

const publicUser = (u, employeeId) => ({ id: String(u._id || u.id), email: u.email, role: u.role, role_label: perms.ROLE_LABEL[u.role], full_name: u.full_name, phone: u.phone,
  employee_id: employeeId ? String(employeeId) : null, permissions: Array.isArray(u.permissions) && u.permissions[0] === '*' ? u.permissions : perms.effective(u) });
// Pre-computed hash so unknown e-mails cost the same time as wrong passwords.
const DUMMY = bcrypt.hashSync('not-a-real-password', 10);

exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const u = await User.findOne({ email }).select('+password_hash').lean();
  const good = await bcrypt.compare(password, u ? u.password_hash : DUMMY);
  if (!u || !good) throw new HttpError(401, 'Incorrect email or password');
  // Status messages are only revealed after the password is verified.
  if (u.approval_status === 'pending') throw new HttpError(403, 'Your access request is waiting for administrator approval.');
  if (u.approval_status === 'rejected') throw new HttpError(403, 'Your access request was not approved. Contact an administrator.');
  const emp = await Employee.findOne({ user_id: u._id }).lean();
  if (!u.is_active || emp?.status === 'inactive') throw new HttpError(401, 'This account is disabled. Contact an administrator.');
  await User.updateOne({ _id: u._id }, { last_login_at: new Date() });
  ok(res, { ...(await sessions.issue(u, req.headers['user-agent'])), user: publicUser(u, emp?._id) });
});
exports.refresh = asyncHandler(async (req, res) => {
  const out = await sessions.rotate(req.body.refresh_token, req.headers['user-agent']);
  const emp = await Employee.findOne({ user_id: out.user._id }).select('_id').lean();
  ok(res, { token: out.token, refresh_token: out.refresh_token, user: publicUser(out.user, emp?._id) });
});
exports.logout = asyncHandler(async (req, res) => { await sessions.revoke(req.body.refresh_token); ok(res, { message: 'Signed out' }); });
exports.logoutAll = asyncHandler(async (req, res) => { await sessions.revokeAll(req.user.id); ok(res, { message: 'Signed out everywhere' }); });
exports.me = asyncHandler(async (req, res) => ok(res, { ...req.user, role_label: perms.ROLE_LABEL[req.user.role] }));

exports.forgot = asyncHandler(async (req, res) => {
  const u = await User.findOne({ email: req.body.email, is_active: true }).lean();
  const payload = { message: 'If that account exists, a reset link has been sent.' };
  if (u) {
    const token = randomKey(32);
    await User.updateOne({ _id: u._id }, { reset_token_hash: sha256(token), reset_expires: new Date(Date.now() + 30 * 60_000) });
    const link = `${cfg.clientOrigin}/reset-password?token=${token}`;
    const r = await sendMail(u.email, 'Reset your Smart Waste password', `Open this link within 30 minutes:\n${link}`).catch(() => ({ sent: false }));
    // Only in development, with no SMTP, expose the link so the flow can be tested.
    if (!r.sent && cfg.env !== 'production') payload.dev_reset_link = link;
  }
  ok(res, payload);
});
exports.reset = asyncHandler(async (req, res) => {
  const u = await User.findOne({ reset_token_hash: sha256(req.body.token), reset_expires: { $gt: new Date() } }).select('_id').lean();
  if (!u) throw new HttpError(400, 'Reset link is invalid or has expired');
  await User.updateOne({ _id: u._id }, { password_hash: await bcrypt.hash(req.body.password, 12), $unset: { reset_token_hash: 1, reset_expires: 1 } });
  await sessions.revokeAll(u._id);
  ok(res, { message: 'Password updated. You can sign in now.' });
});
exports.changePassword = asyncHandler(async (req, res) => {
  const u = await User.findById(req.user.id).select('+password_hash').lean();
  if (!u) throw new HttpError(401, 'Account not found');
  if (!(await bcrypt.compare(req.body.currentPassword, u.password_hash))) throw new HttpError(400, 'Current password is incorrect');
  await User.updateOne({ _id: u._id }, { password_hash: await bcrypt.hash(req.body.newPassword, 12) });
  await sessions.revokeAll(u._id); // other devices are signed out; this one gets a fresh session below
  ok(res, { message: 'Password changed', ...(await sessions.issue(req.user, req.headers['user-agent'])) });
});
exports.updateProfile = asyncHandler(async (req, res) => {
  await User.updateOne({ _id: req.user.id }, { full_name: req.body.full_name, phone: req.body.phone || null });
  ok(res, { message: 'Profile saved' });
});

/** Public sign-up = an access REQUEST. The account cannot sign in until an administrator approves it and chooses its role. */
exports.register = asyncHandler(async (req, res) => {
  const b = req.body;
  const generic = { message: 'Request received. An administrator will review it; you can sign in once it is approved.' };
  if (await User.exists({ email: b.email })) return ok(res, generic, 202); // same answer either way: do not reveal which e-mails exist
  await User.create({ email: b.email, password_hash: await bcrypt.hash(b.password, 12), role: 'employee', full_name: b.full_name, phone: b.phone || null,
    is_active: false, approval_status: 'pending', permissions: [] });
  const alert = (await Alert.create({ type: 'system', priority: 'low',
    message: `New access request from ${b.full_name} (${b.email})${b.message ? `: ${b.message}` : ''}. Review it in Users & Access.` })).toObject();
  require('../services/notifyService').dispatchAlert(alert, null).catch(() => {});
  require('../sockets').emit('admins', 'alert:new', JSON.parse(JSON.stringify({ ...alert, id: String(alert._id) })));
  ok(res, generic, 202);
});

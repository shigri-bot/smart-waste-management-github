const jwt = require('jsonwebtoken');
const cfg = require('../config/env');
const { User, Employee } = require('../models');
const { HttpError, asyncHandler } = require('../utils/errors');
const perms = require('../utils/permissions');

const authenticate = asyncHandler(async (req, _res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw new HttpError(401, 'Authentication required');
  let payload;
  try { payload = jwt.verify(token, cfg.jwtSecret); } catch { throw new HttpError(401, 'Invalid or expired token'); }
  // Role and permissions are re-read from the database on every request, so changes (or disabling a user) apply immediately.
  const doc = await User.findById(payload.sub).lean();
  if (!doc || !doc.is_active || doc.approval_status !== 'approved') throw new HttpError(401, 'Account disabled or not found');
  const emp = await Employee.findOne({ user_id: doc._id }).select('_id').lean();
  const user = { id: String(doc._id), email: doc.email, role: doc.role, full_name: doc.full_name, phone: doc.phone, permissions: doc.permissions, employee_id: emp ? String(emp._id) : null };
  user.permissions = perms.effective(user);
  req.user = user;
  next();
});

/** Coarse role check: authorize('employee'), authorize('admin') ... */
const authorize = (...roles) => (req, _res, next) => {
  if (!req.user || !roles.includes(req.user.role)) return next(new HttpError(403, 'You do not have permission to do this'));
  next();
};
/** Fine-grained check (any-of). Admin always passes; employees never do. */
const requirePermission = (...needed) => (req, _res, next) => {
  const p = req.user?.permissions || [];
  if (p.includes('*') || needed.some((n) => p.includes(n))) return next();
  next(new HttpError(403, `Your account does not have permission (${needed.join(' or ')})`));
};
/** Shared read endpoints: drivers pass (their handlers filter to their own data); staff need the view permission. */
const canView = (perm) => (req, _res, next) => (req.user.role === 'employee' ? next() : requirePermission(perm)(req, _res, next));
const hasPermission = (user, perm) => user.permissions.includes('*') || user.permissions.includes(perm);
const signToken = (user) => jwt.sign({ sub: String(user.id), role: user.role }, cfg.jwtSecret, { expiresIn: cfg.jwtExpiresIn });
module.exports = { authenticate, authorize, requirePermission, canView, hasPermission, signToken };

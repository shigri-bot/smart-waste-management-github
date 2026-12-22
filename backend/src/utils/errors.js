const { serialize } = require('./serialize');
class HttpError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data: serialize(data) });
const ID_RE = /^[a-f\d]{24}$/i;
const isId = (v) => typeof v === 'string' && ID_RE.test(v);
/** Convert an optional id coming from a form ('' | null | undefined -> null). */
const idOrNull = (v) => (v ? String(v) : null);
module.exports = { HttpError, asyncHandler, ok, isId, idOrNull, ID_RE };

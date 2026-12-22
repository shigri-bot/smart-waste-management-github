const logger = require('../utils/logger');
const notFound = (req, res) => res.status(404).json({ success: false, error: `Route not found: ${req.method} ${req.originalUrl}` });
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, _req, res, _next) => {
  let status = err.status || 500;
  let message = err.message;
  if (err.code === 11000) { status = 409; const f = Object.keys(err.keyPattern || {})[0]; message = `A record with this ${f ? f.replace(/_/g, ' ') : 'value'} already exists`; }
  else if (err.name === 'CastError') { status = 400; message = 'Invalid identifier or value'; }
  else if (err.name === 'ValidationError') { status = 422; message = Object.values(err.errors || {}).map((e) => e.message).join('; ') || 'Validation failed'; }
  const unexpected = status >= 500;
  if (unexpected) { logger.error(err.stack || err); message = 'Internal server error'; }
  const body = { success: false, error: message, details: err.details };
  if (unexpected && process.env.NODE_ENV !== 'production') body.debug = err.message; // development only: the real cause
  res.status(status).json(body);
};
module.exports = { notFound, errorHandler };

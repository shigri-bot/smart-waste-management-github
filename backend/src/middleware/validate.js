const { HttpError } = require('../utils/errors');
/** validate(schema, 'body'|'query'|'params') - replaces the source with parsed (coerced, stripped) data. */
const validate = (schema, source = 'body') => (req, _res, next) => {
  const r = schema.safeParse(req[source]);
  if (!r.success) {
    const details = r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    return next(new HttpError(422, 'Validation failed', details));
  }
  req[source] = r.data;
  next();
};
module.exports = { validate };

// zod helpers for routes. Failures become { error } with status 400.
import { z } from 'zod';
import { SLUG_RE } from './slug.js';

export const slug = z.string().trim().max(80).regex(SLUG_RE, 'must be a lowercase slug');

export function httpError(status, message) {
  const e = new Error(message); e.status = status; e.expose = true; return e;
}

const describe = err => {
  const i = err.issues[0];
  const where = i.path.length ? i.path.join('.') + ': ' : '';
  return where + (i.code === 'unrecognized_keys' ? `unknown field ${i.keys.join(', ')}` : i.message);
};

export function parse(schema, value) {
  const r = schema.safeParse(value);
  if (!r.success) throw httpError(400, describe(r.error));
  return r.data;
}

// Middleware: validates req.query and stores the result on req.valid.query.
export const query = schema => (req, res, next) => {
  req.valid = { ...req.valid, query: parse(schema, req.query) };
  next();
};

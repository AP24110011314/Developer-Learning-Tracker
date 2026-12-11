import { z } from 'zod';

export function isHttpUrl(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return true;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export const optionalHttpUrl = z
  .string()
  .max(2000)
  .refine(isHttpUrl, 'URL must use http:// or https://')
  .optional();

export function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse({
      body: req.body,
      query: req.query,
      params: req.params,
    });
    if (!result.success) {
      const errors = result.error.flatten().fieldErrors;
      return res.status(400).json({ message: 'Validation error', errors });
    }
    // Overwrite with parsed (stripped/coerced) values where present
    if (result.data.body) req.body = result.data.body;
    if (result.data.query) req.query = result.data.query;
    if (result.data.params) req.params = result.data.params;
    next();
  };
}

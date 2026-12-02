import { z } from 'zod';
const email = z.string().trim().toLowerCase().email().max(254);
export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100), email,
  password: z.string().min(8, 'Password must have at least 8 characters').max(128),
  role: z.enum(['patient', 'doctor']).default('patient'),
  phone: z.string().trim().max(30).regex(/^[+\d\s().-]*$/, 'Invalid phone number').optional(),
}).strict();
export const loginSchema = z.object({ email, password: z.string().min(1).max(128) }).strict();
export async function parseBody(c, schema) {
  let body;
  try { body = await c.req.json(); } catch { return { error: 'Request body must be valid JSON' }; }
  const result = schema.safeParse(body);
  return result.success ? { data: result.data } : { error: result.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ') };
}

// Email is the login identity and deliberately read-only in this editor.
export const userProfileSchema = z.object({
  name: registerSchema.shape.name,
  phone: registerSchema.shape.phone.unwrap(),
  city: z.string().trim().max(100),
}).strict();

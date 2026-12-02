import { z } from 'zod';
export async function parseBody(c, schema) {
  let body;
  try { body = await c.req.json(); } catch { return { error: 'Request body must be valid JSON' }; }
  const result = schema.safeParse(body);
  return result.success ? { data: result.data } : { error: result.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ') };
}

// Email is the login identity and deliberately read-only in this editor.
export const userProfileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(30).regex(/^[+\d\s().-]*$/, 'Invalid phone number'),
  city: z.string().trim().max(100),
}).strict();

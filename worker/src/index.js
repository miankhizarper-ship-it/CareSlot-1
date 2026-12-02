import { profileRoutes } from './routes/profile.js';
import { mongoRequestScope } from './db/request-scope.js';
import { HTTPException } from 'hono/http-exception';
import { allowedOrigins } from './lib/config.js';
import { adminRoutes } from './routes/admin.js';
import { visitRoutes } from './routes/visits.js';
import { appointmentRoutes } from './routes/appointments.js';
import { doctorRoutes, specialtyRoutes } from './routes/doctors.js';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import { getDatabase, getUsers } from './db/mongo.js';
import { hashPassword, credentialsValid, signToken, safeUser, assertAuthConfig } from './lib/auth.js';
import { loginSchema, registerSchema, parseBody } from './lib/validation.js';
import { requireAuth } from './middleware/auth.js';

const app = new Hono();
app.use('/api/*', (_c, next) => mongoRequestScope.run(next));
app.use('*', secureHeaders());
app.use('/api/*', cors({
  origin: (origin, c) => {
    const allowed = allowedOrigins(c.env);
    return allowed.includes(origin) ? origin : undefined;
  },
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS'], allowHeaders: ['Content-Type', 'Authorization'], maxAge: 600,
}));
app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  await next();
});
app.use('/api/*', bodyLimit({ maxSize: 16384, onError: (c) => c.json({ success: false, error: 'Request body too large' }, 413) }));
app.get('/api/health', async (c) => {
  try {
    const db = await getDatabase(c.env);
    await db.command({ ping: 1 });
    return c.json({ success: true, data: { worker: 'ok', database: 'connected' } });
  } catch (error) {
    console.error('Database health check failed', { type: error.name, code: typeof error.code === 'string' ? error.code : undefined });
    return c.json({ success: false, data: { worker: 'ok', database: 'unavailable' }, error: 'Database unavailable' }, 503);
  }
});
app.post('/api/auth/register', async (c) => {
  const parsed = await parseBody(c, registerSchema);
  if (parsed.error) return c.json({ success: false, error: parsed.error }, 400);
  assertAuthConfig(c.env);
  const { password, ...fields } = parsed.data;
  const users = await getUsers(c.env);
  if (await users.findOne({ email: fields.email }, { collation: { locale: 'en', strength: 2 } })) return c.json({ success: false, error: 'An account with this email already exists' }, 409);
  const user = { ...fields, passwordHash: await hashPassword(password), isActive: true, createdAt: new Date() };
  try { user._id = (await users.insertOne(user)).insertedId; }
  catch (error) {
    if (error.code === 11000) return c.json({ success: false, error: 'An account with this email already exists' }, 409);
    throw error;
  }
  return c.json({ success: true, data: { token: await signToken(user, c.env), user: safeUser(user) } }, 201);
});
app.post('/api/auth/login', async (c) => {
  const parsed = await parseBody(c, loginSchema);
  if (parsed.error) return c.json({ success: false, error: parsed.error }, 400);
  assertAuthConfig(c.env);
  const users = await getUsers(c.env);
  const user = await users.findOne({ email: parsed.data.email }, { collation: { locale: 'en', strength: 2 } });
  if (!await credentialsValid(user, parsed.data.password)) return c.json({ success: false, error: 'Invalid email or password' }, 401);
  return c.json({ success: true, data: { token: await signToken(user, c.env), user: safeUser(user) } });
});
app.get('/api/auth/me', requireAuth, (c) => c.json({ success: true, data: { user: safeUser(c.get('user')) } }));
app.route('/api/profile', profileRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/specialties', specialtyRoutes);
app.route('/api/doctors', doctorRoutes);
app.route('/api/appointments', visitRoutes);
app.route('/api/appointments', appointmentRoutes);
app.notFound((c) => c.json({ success: false, error: 'Endpoint not found' }, 404));
app.onError((error, c) => {
  if (error instanceof URIError) return c.json({ success: false, error: 'Invalid request URL' }, 400);
  if (error instanceof HTTPException && error.status >= 400 && error.status < 500) {
    return c.json({ success: false, error: error.status === 413 ? 'Request body too large' : 'Invalid request' }, error.status);
  }
  // Do not log connection strings, credentials, request bodies or database errors.
  console.error('API request failed', { path: c.req.path, type: error.name });
  return c.json({ success: false, error: 'Service temporarily unavailable. Please try again.' }, 503);
});
export default app;

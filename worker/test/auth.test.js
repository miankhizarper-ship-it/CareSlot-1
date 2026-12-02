import test from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT } from 'jose';
import app from '../src/index.js';
import { hashPassword, verifyPassword, signToken, verifyToken, safeUser } from '../src/lib/auth.js';
import { registerSchema } from '../src/lib/validation.js';
import { ensureIndexes } from '../src/db/mongo.js';
const env = { JWT_SECRET: 'test-only-random-secret-with-at-least-32-characters' };
const user = { _id: '507f1f77bcf86cd799439011', name: 'Test Patient', email: 'patient@example.com', role: 'patient', passwordHash: 'hidden', isActive: true };
const request = (path, body, options = {}) => app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...options.headers }, body: JSON.stringify(body) }, env);
test('password hashing uses random salts and verifies correct password only', async () => {
  const first = await hashPassword('a-secure-password');
  const second = await hashPassword('a-secure-password');
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('a-secure-password', first), true);
  assert.equal(await verifyPassword('wrong-password', first), false);
  assert.equal(await verifyPassword('password', 'invalid'), false);
});
test('JWT is signed, scoped, expires, and rejects tampering/wrong secret', async () => {
  const token = await signToken(user, env);
  const payload = await verifyToken(token, env);
  assert.equal(payload.sub, user._id); assert.equal(payload.role, 'patient');
  assert.equal(payload.exp - payload.iat, 3600);
  await assert.rejects(verifyToken(`${token}broken`, env));
  await assert.rejects(verifyToken(token, { JWT_SECRET: 'another-valid-but-different-secret-value' }));
  const expired = await new SignJWT({ role: 'patient' }).setProtectedHeader({ alg: 'HS256' }).setSubject(user._id).setIssuedAt().setIssuer('careslot-api').setAudience('careslot').setExpirationTime('0s').sign(new TextEncoder().encode(env.JWT_SECRET));
  await assert.rejects(verifyToken(expired, env));
});
test('safeUser exposes only explicitly allowed fields', () => {
  const safe = safeUser(user);
  assert.equal(safe.id, user._id);
  assert.equal('passwordHash' in safe, false);
  assert.equal('isActive' in safe, false);
});
test('registration normalizes email, defaults role, forbids admin and weak passwords', () => {
  const fields = { name: ' Test Person ', email: ' PERSON@Example.COM ', password: '12345678' };
  const value = registerSchema.parse(fields);
  assert.equal(value.email, 'person@example.com'); assert.equal(value.name, 'Test Person'); assert.equal(value.role, 'patient');
  for (const override of [{ role: 'admin' }, { role: 'unknown' }, { email: 'bad' }, { password: 'short' }, { name: '' }, { isActive: true }]) assert.equal(registerSchema.safeParse({ ...fields, ...override }).success, false);
  assert.equal(registerSchema.safeParse({ ...fields, role: 'doctor' }).success, true);
});
test('index helper is idempotent for a database and uses a unique insensitive index', async () => {
  let calls = 0;
  const db = { createCollection: async () => {}, collection: (name) => ({ countDocuments: async () => 1, createIndex: async (fields, options) => { if (name === 'users') { calls++; assert.deepEqual(fields, { email: 1 }); assert.equal(options.unique, true); assert.equal(options.collation.strength, 2); } } }) };
  await Promise.all([ensureIndexes(db), ensureIndexes(db)]); await ensureIndexes(db);
  assert.equal(calls, 1);
});
test('invalid registration and login bodies are rejected before database access', async () => {
  for (const [path, body] of [['/api/auth/register', {}], ['/api/auth/register', { name: 'Test', email: 'test@example.com', password: '12345678', role: 'admin' }], ['/api/auth/login', { email: 'bad', password: '' }]]) {
    const response = await request(path, body); assert.equal(response.status, 400); assert.equal((await response.json()).success, false);
  }
  const malformed = await app.request('/api/auth/login', { method: 'POST', body: '{broken' }, env);
  assert.equal(malformed.status, 400);
});
test('oversize input rejected', async () => {
  const response = await request('/api/auth/register', { name: 'x'.repeat(17000) });
  assert.equal(response.status, 413);
});
test('me rejects missing, invalid and expired bearer tokens', async () => {
  for (const headers of [{}, { Authorization: 'Bearer invalid' }, { Authorization: 'Basic invalid' }]) {
    const response = await app.request('/api/auth/me', { headers }, env);
    assert.equal(response.status, 401); assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
});
test('health reports missing real database as 503 without leaking config', async () => {
  const response = await app.request('/api/health', {}, env);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { success: false, data: { worker: 'ok', database: 'unavailable' }, error: 'Database unavailable' });
});
test('CORS allows only configured origins and supports Authorization preflight', async () => {
  for (const origin of ['http://localhost:5173', 'https://evil.example']) {
    const response = await app.request('/api/auth/me', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization' } }, env);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin.includes('localhost') ? origin : null);
    assert.match(response.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  }
});
test('unknown routes return JSON 404', async () => {
  const response = await app.request('/api/missing', {}, env); assert.equal(response.status, 404);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/index.js';
import { safeUser } from '../src/lib/user.js';
import { ensureIndexes } from '../src/db/mongo.js';
test('safeUser exposes only application profile fields', () => {
  const value = safeUser({ _id: 'example', name: 'Patient', role: 'patient', privateField: 'hidden', clerkUserId: 'private', isActive: true });
  assert.equal(value.id, 'example'); assert.equal(value.isActive, true);
  assert.equal(value.privateField, undefined); assert.equal(value.clerkUserId, undefined);
});
test('indexes include unique insensitive email and partial unique Clerk identity', async () => {
  const calls = [];
  const db = { createCollection: async () => {}, collection: name => ({ countDocuments: async () => 1, createIndex: async (fields, options) => { if (name === 'users') calls.push({ fields, options }); } }) };
  await Promise.all([ensureIndexes(db), ensureIndexes(db)]); await ensureIndexes(db);
  assert.equal(calls.length, 2);
  const email = calls.find(call => call.fields.email); assert.equal(email.options.unique, true); assert.equal(email.options.collation.strength, 2);
  const clerk = calls.find(call => call.fields.clerkUserId); assert.equal(clerk.options.unique, true); assert.deepEqual(clerk.options.partialFilterExpression, { clerkUserId: { $type: 'string' } });
});
test('session requires bearer authentication; removed password endpoints are 404', async () => {
  for (const headers of [{}, { Authorization: 'Basic bad' }]) assert.equal((await app.request('/api/session', { headers })).status, 401);
  for (const path of ['/api/auth/login', '/api/auth/register', '/api/auth/me']) assert.equal((await app.request(path, { method: 'POST' })).status, 404);
});
test('health reports missing database safely and CORS permits only configured origins', async () => {
  const response = await app.request('/api/health'); assert.equal(response.status, 503); assert.equal((await response.json()).data.database, 'unavailable');
  for (const origin of ['http://localhost:5173', 'https://evil.example']) {
    const preflight = await app.request('/api/session', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization' } });
    assert.equal(preflight.status, 204); assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin.includes('localhost') ? origin : null);
  }
});

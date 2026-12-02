import test from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { ObjectId } from 'mongodb';
import { createProfileRoutes } from '../src/routes/profile.js';
import { userProfileSchema } from '../src/lib/validation.js';
const owner = { _id: new ObjectId(), name: 'Patient One', email: 'patient@example.test', role: 'patient', passwordHash: 'private', isActive: true };
function fixture() {
  const calls = [];
  const routes = createProfileRoutes({
    authenticate: async (c, next) => { c.set('user', owner); await next(); },
    usersFor: async () => ({ findOneAndUpdate: async (...args) => { calls.push(args); return { ...owner, ...args[1].$set }; } }),
  });
  return { app: new Hono().route('/profile', routes), calls };
}
test('profile requires authentication by default', async () => {
  const app = new Hono().route('/profile', createProfileRoutes());
  for (const method of ['GET', 'PUT']) assert.equal((await app.request('/profile', { method })).status, 401);
});
test('profile reads safe fields and updates only authenticated owner', async () => {
  const { app, calls } = fixture();
  const read = await (await app.request('/profile')).json();
  assert.equal(read.data.user.email, owner.email);
  assert.equal(read.data.user.passwordHash, undefined);
  const response = await app.request('/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '  Updated Patient  ', phone: '+92 300 1234567', city: ' Peshawar ' }) });
  assert.equal(response.status, 200);
  const { user } = (await response.json()).data;
  assert.equal(user.name, 'Updated Patient'); assert.equal(user.city, 'Peshawar');
  assert.equal(user.role, 'patient'); assert.equal(user.email, owner.email); assert.equal(user.passwordHash, undefined);
  assert.deepEqual(calls[0][0], { _id: owner._id, isActive: { $ne: false } });
  assert.equal(calls[0][1].$set.role, undefined);
});
test('profile rejects identity/role injection, bad fields and malformed bodies', async () => {
  const { app, calls } = fixture();
  for (const body of [JSON.stringify({ name: 'Valid Name', phone: '', city: '', role: 'admin' }), JSON.stringify({ name: 'Valid Name', phone: '', city: '', email: 'other@example.test' }), JSON.stringify({ name: 'x', phone: 'bad!', city: '' }), '{']) {
    assert.equal((await app.request('/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body })).status, 400);
  }
  assert.equal(calls.length, 0);
  assert.equal(userProfileSchema.safeParse({ name: 'Valid Name', phone: '', city: '' }).success, true);
});
test('suspended/deleted account cannot be updated', async () => {
  const app = new Hono().route('/profile', createProfileRoutes({ authenticate: async (c, next) => { c.set('user', owner); await next(); }, usersFor: async () => ({ findOneAndUpdate: async () => null }) }));
  assert.equal((await app.request('/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Valid Name', phone: '', city: '' }) })).status, 401);
});

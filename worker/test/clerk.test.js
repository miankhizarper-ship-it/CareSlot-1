import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ObjectId } from 'mongodb';
import { verifyClerkSession, resolveClerkUser } from '../src/lib/clerk.js';
import { createRequireAuth, requireRole } from '../src/middleware/auth.js';
const { publicKey, privateKey } = await generateKeyPair('RS256');
const env = { CLERK_JWT_KEY: await exportSPKI(publicKey), CLERK_SECRET_KEY: 'sk_test_unit_only', CLERK_PUBLISHABLE_KEY: 'pk_test_unit_only', CLERK_ISSUER_URL: 'https://unit.clerk.accounts.dev', ALLOWED_ORIGINS: 'https://care.example' };
async function signed(overrides = {}, key = privateKey) {
  return new SignJWT({ sid: 'sess_123', azp: 'https://care.example', ...overrides }).setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'unit', cat: 'cl_B7d4PD111AAA' }).setSubject(overrides.sub ?? 'user_123').setIssuer(overrides.iss ?? env.CLERK_ISSUER_URL).setIssuedAt().setNotBefore(Math.floor(Date.now()/1000)-1).setExpirationTime(overrides.exp ?? '1m').sign(key);
}
test('real Clerk SDK verifies WebCrypto RS256 sessions using PEM, issuer and authorized party', async () => {
  const claims = await verifyClerkSession(await signed(), env);
  assert.equal(claims.sub, 'user_123'); assert.equal(claims.sid, 'sess_123');
});
test('Clerk verifier rejects expiry, wrong issuer/party/key, tampering and non-session subjects', async () => {
  const other = await generateKeyPair('RS256');
  for (const token of [await signed({ exp: 1 }), await signed({ iss: 'https://other.clerk.accounts.dev' }), await signed({ azp: 'https://evil.example' }), await signed({ sub: 'machine_123' }), await signed({ sid: null }), await signed({ azp: null }), await signed({ sts: 'pending' }), await signed({}, other.privateKey), `${await signed()}broken`]) {
    await assert.rejects(verifyClerkSession(token, env), error => error.status === 401);
  }
  await assert.rejects(verifyClerkSession(await signed(), {}), /configuration/);
});
const identity = { id: 'user_123', firstName: 'Care', lastName: 'Patient', primaryEmailAddressId: 'email1', emailAddresses: [{ id: 'email1', emailAddress: ' Person@Example.COM ', verification: { status: 'verified' } }], publicMetadata: {}, unsafeMetadata: { role: 'admin' } };
function store(initial = []) {
  const rows = initial.map(item => ({ ...item }));
  const calls = [];
  return { rows, calls,
    findOne: async query => rows.find(row => query.clerkUserId ? row.clerkUserId === query.clerkUserId : row.email.toLowerCase() === query.email.toLowerCase()) || null,
    findOneAndUpdate: async (query, update) => { calls.push(query); const row = rows.find(item => item._id === query._id && !item.clerkUserId); if (!row) return null; Object.assign(row, update.$set); return row; },
    insertOne: async row => { if (rows.some(item => item.clerkUserId === row.clerkUserId || item.email.toLowerCase() === row.email.toLowerCase())) throw Object.assign(Error('duplicate'), { code: 11000 }); row._id = new ObjectId(); rows.push(row); return { insertedId: row._id }; },
  };
}
test('new verified users default patient; only trusted public doctor metadata accepted, never admin', async () => {
  for (const role of [undefined, 'admin', 'doctor']) {
    const users = store(); const user = await resolveClerkUser(users, { sub: 'user_123', role: 'admin' }, {}, async () => ({ ...identity, publicMetadata: { careSlotRole: role } }));
    assert.equal(user.role, role === 'doctor' ? 'doctor' : 'patient'); assert.equal(user.email, 'person@example.com'); assert.equal(user.clerkUserId, 'user_123');
  }
});
test('verified legacy email links once, preserves Mongo identity, role and suspension', async () => {
  const id = new ObjectId(); const users = store([{ _id: id, email: 'PERSON@example.com', role: 'admin', isActive: false }]);
  const user = await resolveClerkUser(users, { sub: 'user_123' }, {}, async () => identity);
  assert.equal(user._id, id); assert.equal(user.role, 'admin'); assert.equal(user.isActive, false); assert.ok(users.calls[0].$or);
  await resolveClerkUser(users, { sub: 'user_123' }, {}, async () => { throw Error('linked users do not need network'); });
});
test('unverified primary email and email already owned by another Clerk identity never link', async () => {
  await assert.rejects(resolveClerkUser(store(), { sub: 'user_123' }, {}, async () => ({ ...identity, emailAddresses: [] })), error => error.status === 403);
  const users = store([{ _id: new ObjectId(), email: 'person@example.com', clerkUserId: 'user_other' }]);
  await assert.rejects(resolveClerkUser(users, { sub: 'user_123' }, {}, async () => identity), error => error.status === 409);
});
test('concurrent provisioning converges to unique Clerk user; DB errors are not auth errors', async () => {
  const users = store();
  const values = await Promise.all([1,2].map(() => resolveClerkUser(users, { sub: 'user_123' }, {}, async () => identity)));
  assert.equal(values[0]._id.toString(), values[1]._id.toString()); assert.equal(users.rows.length, 1);
  await assert.rejects(resolveClerkUser({ findOne: async () => { throw Error('database offline'); } }, { sub: 'user_123' }, {}), /offline/);
});
test('middleware rechecks database role/suspension on each request and ignores token role', async () => {
  const row = { _id: new ObjectId(), clerkUserId: 'user_123', role: 'admin', isActive: true };
  const users = store([row]);
  const authenticate = createRequireAuth({ usersFor: async () => users, verify: async () => ({ sub: 'user_123', role: 'admin' }) });
  const app = new Hono(); app.get('/', authenticate, requireRole('admin'), c => c.json({ ok: true }));
  const request = () => app.request('/', { headers: { Authorization: 'Bearer signed-session' } });
  assert.equal((await request()).status, 200);
  users.rows[0].role = 'patient'; assert.equal((await request()).status, 403);
  users.rows[0].role = 'admin'; users.rows[0].isActive = false; assert.equal((await request()).status, 403);
  users.rows[0].isActive = true; users.rows[0].role = 'unknown'; assert.equal((await request()).status, 403);
});
test('bad sessions fail before database access; Clerk/API outages are not bypassed', async () => {
  let reads = 0;
  const app = new Hono(); app.onError((error,c) => c.json({ error: 'safe' }, error.status || 503));
  app.get('/', createRequireAuth({ usersFor: async () => { reads++; }, verify: async () => { throw new HTTPException(401); } }), c => c.json({ ok:true }));
  assert.equal((await app.request('/', { headers: { Authorization: 'Bearer invalid' } })).status, 401); assert.equal(reads, 0);
});

test('two Clerk identities cannot concurrently claim the same normalized email', async () => {
  const users = store();
  const results = await Promise.allSettled(['user_123', 'user_other'].map(sub => resolveClerkUser(users, { sub }, {}, async () => ({ ...identity, id: sub }))));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.status, 409);
  assert.equal(users.rows.length, 1);
});

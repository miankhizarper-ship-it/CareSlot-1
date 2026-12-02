// Real HTTP/Atlas smoke test. Creates only uniquely tagged disposable users.
// Run with Worker running: npm run test:integration -w worker
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
const base = process.env.TEST_API_URL || 'http://127.0.0.1:8787';
async function call(path, { token, body, ...options } = {}) {
  const response = await fetch(`${base}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) });
  return { status: response.status, headers: response.headers, body: await response.json() };
}
let checks = 0;
function pass(message) { checks++; console.log(`PASS ${message}`); }
for (const [path, options, status] of [
  ['/api/auth/me', {}, 401],
  ['/api/auth/me', { token: 'invalid' }, 401],
  ['/api/auth/register', { method: 'POST', body: { name: 'Test', email: 'test@example.com', password: '12345678', role: 'admin' } }, 400],
  ['/api/auth/register', { method: 'POST', body: {} }, 400],
  ['/api/auth/login', { method: 'POST', body: { email: 'bad', password: '' } }, 400],
  ['/api/missing', {}, 404],
]) {
  const result = await call(path, options); assert.equal(result.status, status); assert.equal(result.body.success, false); pass(`${path}: HTTP ${status}`);
}
for (const origin of ['http://localhost:5173', 'https://untrusted.example']) {
  const response = await fetch(`${base}/api/auth/me`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization' } });
  assert.equal(response.status, 204); assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin.includes('localhost') ? origin : null); pass(`CORS ${origin}`);
}
const health = await call('/api/health');
if (health.status !== 200) {
  assert.equal(health.status, 503);
  assert.equal(health.body.data.database, 'unavailable');
  console.log(`BLOCKED real database unavailable: ${checks} non-database checks passed. Persistence/auth success tests NOT run.`);
  process.exitCode = 2;
} else {
  pass('Worker MongoDB health');
  const file = readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8');
  const local = Object.fromEntries(file.trim().split('\n').map(line => { const i = line.indexOf('='); return [line.slice(0,i), line.slice(i+1)]; }));
  const client = new MongoClient(process.env.MONGODB_URI || local.MONGODB_URI, { serverSelectionTimeoutMS: 7000 });
  const tag = randomBytes(10).toString('hex');
  const emails = [`phase1-${tag}@example.invalid`, `phase1-doctor-${tag}@example.invalid`, `phase1-race-${tag}@example.invalid`];
  // Establish a cleanup connection before creating any disposable accounts.
  await client.connect();
  const users = client.db(process.env.MONGODB_DB_NAME || local.MONGODB_DB_NAME).collection('users');
  const password = randomBytes(24).toString('base64url');
  const fields = { name: 'Phase One Disposable Test', email: emails[0], password };
  try {
    let result = await call('/api/auth/register', { method: 'POST', body: fields });
    assert.equal(result.status, 201); assert.equal(result.body.data.user.role, 'patient');
    assert.equal('passwordHash' in result.body.data.user, false); pass('patient registration and safe user');
    const token = result.body.data.token;
    let stored = await users.findOne({ email: emails[0] });
    assert.ok(stored); assert.notEqual(stored.passwordHash, password); pass('real persistence and hashed password');
    result = await call('/api/auth/login', { method: 'POST', body: { email: emails[0].toUpperCase(), password } });
    assert.equal(result.status, 200); pass('normalized login');
    result = await call('/api/auth/me', { token }); assert.equal(result.status, 200); assert.equal(result.body.data.user.email, emails[0]); pass('JWT me');
    result = await call('/api/auth/register', { method: 'POST', body: { ...fields, email: emails[0].toUpperCase() } }); assert.equal(result.status, 409); pass('duplicate email');
    result = await call('/api/auth/login', { method: 'POST', body: { email: emails[0], password: 'wrong-password' } }); assert.equal(result.status, 401); pass('wrong password');
    result = await call('/api/auth/register', { method: 'POST', body: { ...fields, email: emails[1], role: 'doctor' } }); assert.equal(result.status, 201); assert.equal(result.body.data.user.role, 'doctor'); pass('doctor registration');
    const race = await Promise.all([1, 2].map(() => call('/api/auth/register', { method: 'POST', body: { ...fields, email: emails[2] } })));
    assert.deepEqual(race.map(r => r.status).sort(), [201, 409]); pass('concurrent duplicate registration');
    await users.updateOne({ email: emails[0] }, { $set: { role: 'admin' } });
    result = await call('/api/auth/me', { token }); assert.equal(result.body.data.user.role, 'admin'); pass('current database role honored');
    await users.updateOne({ email: emails[0] }, { $set: { isActive: false } });
    result = await call('/api/auth/me', { token }); assert.equal(result.status, 401); pass('inactive account rejected');
  } finally {
    const deleted = await users.deleteMany({ email: { $in: emails } });
    console.log(`Cleanup: ${deleted.deletedCount} disposable test accounts removed.`);
    await client.close();
  }
  console.log(`PASS all ${checks} live checks`);
}

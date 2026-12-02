// Non-destructive HTTP checks. Authentication success needs a real Clerk session.
import assert from 'node:assert/strict';
const base = (process.env.TEST_API_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
async function call(path, token) {
  const response = await fetch(`${base}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(20000) });
  return { status: response.status, body: await response.json() };
}
assert.equal((await call('/api/session')).status, 401);
assert.equal((await call('/api/missing')).status, 404);
const health = await call('/api/health');
assert.ok([200, 503].includes(health.status));
console.log(`PASS unauthenticated session and unknown endpoint checks; database health HTTP ${health.status}`);
if (!process.env.CLERK_TEST_PATIENT_TOKEN || health.status !== 200) {
  console.error('BLOCKED authenticated check: need healthy Atlas and CLERK_TEST_PATIENT_TOKEN from a real Clerk session.'); process.exitCode = 2;
} else {
  const session = await call('/api/session', process.env.CLERK_TEST_PATIENT_TOKEN);
  assert.equal(session.status, 200); assert.equal(session.body.data.user.isActive, true);
  assert.ok(['patient', 'doctor', 'admin'].includes(session.body.data.user.role));
  console.log('PASS real Clerk session and application profile sync');
}

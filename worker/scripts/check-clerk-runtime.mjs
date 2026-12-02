// Offline contract test in real workerd. Synthetic keys are used only here;
// no endpoint or authentication bypass is added to the application.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { generateKeyPair, exportSPKI, SignJWT } from 'jose';
import { fileURLToPath } from 'node:url';
const { publicKey, privateKey } = await generateKeyPair('RS256');
const token = await new SignJWT({ sid: 'sess_runtime', azp: 'https://care.example' })
  .setProtectedHeader({ alg: 'RS256', kid: 'runtime', typ: 'JWT', cat: 'cl_B7d4PD111AAA' })
  .setSubject('user_runtime').setIssuer('https://runtime.clerk.accounts.dev').setIssuedAt().setExpirationTime('1m').sign(privateKey);
const bundle = await build({
  stdin: { contents: `import { verifyClerkSession } from './src/lib/clerk.js';
    export default { async fetch(request, env) {
      try { const result = await verifyClerkSession(await request.text(), env); return Response.json({ sub: result.sub }); }
      catch (error) { return Response.json({ rejected: true }, { status: error.status || 503 }); }
    } };`, resolveDir: fileURLToPath(new URL('../', import.meta.url)), sourcefile: 'clerk-runtime-test.js' },
  bundle: true, write: false, format: 'esm', platform: 'browser', conditions: ['workerd', 'worker', 'browser'], external: ['node:*'],
});
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: bundle.outputFiles[0].text, compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'], bindings: {
  CLERK_JWT_KEY: await exportSPKI(publicKey), CLERK_SECRET_KEY: 'sk_test_offline_only', CLERK_PUBLISHABLE_KEY: 'pk_test_offline_only',
  CLERK_ISSUER_URL: 'https://runtime.clerk.accounts.dev', ALLOWED_ORIGINS: 'https://care.example',
} }));
try {
  const valid = await mf.dispatchFetch('http://localhost/', { method: 'POST', body: token });
  assert.equal(valid.status, 200); assert.equal((await valid.json()).sub, 'user_runtime');
  const invalid = await mf.dispatchFetch('http://localhost/', { method: 'POST', body: token + 'tampered' });
  assert.equal(invalid.status, 401);
  console.log('PASS real workerd Clerk SDK verification: valid RS256 session accepted, tampered signature rejected (offline synthetic keys; NOT live Clerk/Atlas).');
} finally { await mf.dispose(); }

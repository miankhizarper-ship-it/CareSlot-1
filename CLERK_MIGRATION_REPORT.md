# Completion Report — Clerk authentication migration

## 1. Removed custom auth; changed files

Removed `worker/src/lib/auth.js` entirely: no PBKDF2 credential derivation/comparison,
custom HS256 signing/verification or custom secret configuration remains in runtime code.
Removed `/api/auth/register`, `/api/auth/login`, `/api/auth/me`, credential input schemas,
custom React credential form/role selector, local app token storage and storage-event helpers.
The removed endpoints now return 404. `jose` is a dev dependency only, for independent
RSA signing of synthetic verification-test tokens; it is not a replacement app JWT issuer.

Added `worker/src/lib/clerk.js` for the official Clerk backend SDK verification and account
resolution, and `worker/src/lib/user.js` for allowlisted serialization. Updated auth middleware,
index definitions, session route, profile serializer imports, package manifests and lockfile.
The profile API remains name/phone/city only; it cannot edit email, roles or account status.

Frontend root now wraps the app in the requested `@clerk/clerk-react` ClerkProvider.
`AuthPage.jsx` renders Clerk SignIn/SignUp at nested `/login/*` and `/register/*` routes.
`AuthContext.jsx` now holds only the backend CareSlot application profile and uses Clerk
session state, `getToken()` and `signOut()`. The API helper and all authenticated domain
views request a current Clerk token per call instead of accepting a persisted custom JWT.
Session identity switching suppresses a previous account's resolved profile. Existing
protected role redirects consume the backend-resolved role, not Clerk client metadata.

Updated setup helper, example environments, deployment config comments and HTTP/live
verifiers. Removed obsolete password/JWT tests; retained domain tests (privacy fixtures
use a generic private field instead of the removed credential field), updated index count,
and added Clerk verification/linking/guard tests. Business handlers for specialties,
doctor profiles/schedules/slots, atomic booking/rescheduling, queue/notes/follow-ups,
patient history/reviews and admin operations are not rewritten.

## 2. Verification, provisioning, roles and suspension

- `Authorization: Bearer <Clerk session JWT>` is verified with `@clerk/backend` verifyToken.
  Worker config requires secret/public key, exact HTTPS issuer and a nonempty origin allowlist.
  Signature, expiry/time claims, issuer and authorized party are checked; additional guards
  require Clerk user/session subjects, finite exp/iat, allowed azp and a non-pending session.
- Optional PEM `CLERK_JWT_KEY` enables networkless signature checking; otherwise Clerk JWKS
  resolution uses the backend SDK. Clerk Backend API remains necessary for first provisioning.
- `GET /api/session` authenticates, resolves/provisions the Mongo user, checks suspension/role
  and returns the safe app profile including `isActive`. No secret or raw Clerk profile leaks.
- Existing `clerkUserId` lookup rereads DB role/status on every protected request. Unlinked
  subjects fetch the Clerk user server-side and require a verified primary email. Arbitrary
  JWT email/role and unsafeMetadata are never accepted as linking/authorization inputs.
- Case-insensitive normalized email links existing users through a conditional atomic update.
  Mongo `_id`, role, isActive and all domain references are preserved. A different Clerk owner
  yields 409, not reassignment. Unique email and partial unique Clerk-ID indexes plus rereads
  handle concurrent provisioning/linking without dropping uniqueness checks.
- New users default patient; administrator-controlled Clerk publicMetadata.careSlotRole may
  provision a new doctor. Metadata never grants admin, nor overwrites an existing DB role.
  Admin promotion remains a trusted DB administrative operation.
- DB `isActive: false` and unsupported DB roles return 403 even for valid signed sessions;
  role guards enforce each endpoint's current DB role. Invalid/expired sessions return 401;
  dependency/configuration failures fail closed (503); no local mock-auth fallback exists.
- Offline JWT verification honors short-lived session expiry, not instantaneous remote Clerk
  session revocation. Use DB suspension for immediate CareSlot denial, and test Clerk session
  revocation/expiration behavior before release.

## 3. Configuration and cutover

Frontend: `VITE_CLERK_PUBLISHABLE_KEY` (required), optional `VITE_API_URL` (defaults `/api`).
Worker: `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, exact `CLERK_ISSUER_URL`, optional
`CLERK_JWT_KEY`, `ALLOWED_ORIGINS` (also azp allowlist), `MONGODB_URI`, `MONGODB_DB_NAME`.

No real Clerk key supplied in chat is hardcoded or added to tracked files. No private keys,
Clerk secret or test sessions were provided/configured here. Set values privately in ignored
environments or Cloudflare secrets. Production origins intentionally remain fail-closed.
`README.md`, `client/.env.example`, `worker/.dev.vars.example`, `worker/wrangler.toml` and
`docs/DEPLOYMENT.md` describe matching Clerk instances, URL routing, roles, deployment,
legacy account linking and staging acceptance. Historical Phase 1–6 reports remain historical.

**Data cleanup is still an operator action:** removed code does not erase existing Atlas
credential fields. After backup and verified Clerk cutover, run the explicit `$unset` migration
in the deployment guide to remove legacy password hashes. Remove obsolete custom secrets,
clear old site storage and have users establish verified Clerk identities. No credentials
are imported into Clerk, and no custom-password compatibility login survives this change.

## 4. Actual command results

- `npm ci`: passed from the updated lockfile; no actual keys required for installation/build.
- `npm test` (latest run): **89/89 passed** — 1 setup, 79 Worker, 9 client.
- `npm run build`: passed (production Vite build; does not prove configured Clerk UI works live).
- `npm run check:worker`: passed development Worker dry-run.
- `npm run check:production`: passed production Worker dry-run.
- `npm run check:clerk-runtime -w worker`: passed in real workerd through Miniflare with
  nodejs_compat; valid synthetic RS256 session accepted, tampered signature rejected.
- `npm run check`: passed the combined suite/build/both dry-runs/runtime harness.
- `git diff --check`: passed.
- `node --check worker/scripts/verify-live.mjs` and smoke script: passed syntax validation.
- `npm audit`: **exit 1, two moderate findings**, standardwebhooks → @stablelib/ed25519
  signature-malleability advisory. `npm audit fix` was attempted and did not resolve them
  within installed constraints. No forced major transitive override or audit suppression added.

Caveats: npm deprecates the specifically requested `@clerk/clerk-react` in favor of
`@clerk/react`. Worker dry runs retain the pre-existing MongoDB/unenv `whatwg-url` default
export warning. These are documented, not represented as resolved. Miniflare's test-only
version is pinned to the version already used by Wrangler to avoid unrelated runtime drift.

The runtime check and cryptographic unit tests use **synthetic test keys only**, not a
live Clerk instance. DB linking/uniqueness tests use controlled doubles, not real Atlas.

## 5. Pending live verification and blockers

No private `worker/.dev.vars` or `client/.env.local` exists in this checkout, and real
CLERK_TEST_PATIENT_TOKEN/CLERK_TEST_DOCTOR_TOKEN sessions were not supplied. The sandbox's
outbound host allowlist also excludes Clerk and Atlas hosts. Therefore no live Clerk login,
Backend API/JWKS fetch, user linking, Atlas persistence/concurrency or authenticated browser
acceptance is claimed. No production deployment was performed.

Mian's checklist in `docs/DEPLOYMENT.md` covers:

1. Configure matching Clerk keys/issuer/origins and real Atlas; actual verified-email signup,
   login, multistep routes, signout, cross-tab changes, expiry/revocation and retry states.
2. Link legacy patient/doctor/admin users; verify preserved IDs/roles/history and collision
   denial. Audit/build unique indexes and clean old credential fields after backup/cutover.
3. Verify DB role changes/suspension block existing sessions immediately; no unsafe metadata
   privilege escalation. Test new-doctor provisioning and admin promotion policy.
4. Real profile edits, discovery/schedules/slots, 201/409 concurrent booking, reschedule
   collision preservation, cancellation, doctor visit flows, reviews and admin operations.
5. Run the updated real-session smoke/live scripts only against isolated disposable staging
   accounts/DB. Review cleanup; test users are retained/reactivated, not silently deleted.
6. Browser/mobile dialogs, navigation, forms and deployment SPA/CORS settings; address
   dependency findings, abuse controls and privacy/security review before production sign-off.

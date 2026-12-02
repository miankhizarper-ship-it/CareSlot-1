# CareSlot — Clerk, Atlas, Local Setup & Deployment

**Release status:** automated checks are separate from live Clerk/Atlas/browser acceptance.
Never treat a Worker dry run or offline token test as deployment/live integration sign-off.
This guide supersedes historical Phase 1–6 custom authentication instructions.

## 1. Secrets and Clerk instance

Use Node >=22.12 and a real MongoDB Atlas 6+ replica set with transaction support.
Rotate any previously exposed Atlas credentials. Never paste real secrets/tokens into
chat, commits, command arguments or shared logs. Remove obsolete custom JWT secrets
from local/deployed environments; no runtime code consumes them anymore.

Create/configure a Clerk application with verified email signup/signin. Use one instance
consistently for frontend, Worker secret/public key, issuer and optional JWT public key.
Add exact frontend URLs to Clerk's allowed development/production origins and redirect
settings. Configure email verification/recovery/MFA in Clerk as appropriate; CareSlot
does not implement its own credential forms or password storage.

```sh
npm ci
npm run setup:local  # copies worker template if missing; never overwrites private config
cp client/.env.example client/.env.local
```

Edit the ignored files privately:

- `client/.env.local`: `VITE_CLERK_PUBLISHABLE_KEY` from Clerk; optional `VITE_API_URL=/api`.
- `worker/.dev.vars`: `MONGODB_URI`, `MONGODB_DB_NAME`, `CLERK_SECRET_KEY`,
  `CLERK_PUBLISHABLE_KEY`, `CLERK_ISSUER_URL`, `ALLOWED_ORIGINS`.
- Optional `CLERK_JWT_KEY`: Clerk PEM public signing key, with literal `\n` escapes
  supported. Without it the SDK retrieves signing keys using Clerk Backend API.
  If pinned, rotate it when Clerk rotates signing keys. Provisioning still needs the secret key.
- `CLERK_ISSUER_URL` must exactly equal the token's issuer (HTTPS origin, no trailing slash).
- `ALLOWED_ORIGINS` must list exact frontend origins, no wildcard/path/trailing slash.
  It is also the JWT `azp` allowlist. Default local origins are localhost/127.0.0.1:5173;
  production is fail-closed until explicitly configured. Add a preview origin deliberately
  if testing remotely; don't allow all `*.e2b.app` origins.

Do not put real keys in `.example` files or TOML. Client VITE values are public build-time
configuration; NEVER put Clerk secret/MongoDB URI/private keys there. A missing frontend
publishable key yields a setup screen, not fake authentication.

## 2. Start locally

```sh
npm run dev  # Vite :5173 + Worker :8787
# or separate terminals: npm run dev:worker / npm run dev:client
curl -i http://127.0.0.1:8787/api/health
npm run check
npm audit
```

Vite proxies same-origin `/api` internally. A remote browser must not call its own
localhost for the backend. For deployed Pages, configure `VITE_API_URL` to the Worker
URL ending in `/api`, and add the Pages/custom origins to both Clerk and Worker settings.

Health checks MongoDB only; it does not prove Clerk is configured. Session verification is
`GET /api/session` with a real current Clerk `Authorization: Bearer <session-token>`.
Missing/invalid/expired sessions return 401; suspended/invalid-role app accounts return
403; linking collisions return 409; dependency/configuration failures return safe 503.
The frontend offers retry/sign-out on session sync failures rather than pretending to sign in.
Offline signature verification does not instantly revoke a signed token in Clerk: Clerk
revocation/deletion takes effect by short-lived JWT expiration. DB suspension is checked
on every protected request and is the immediate application-level block.

Atlas must permit the actual runtime's egress, with valid TLS/SCRAM and initializer
permissions (createCollection/createIndex/collMod plus domain reads/writes). Do not
blindly open Atlas network access or disable TLS. A Node connection is not proof that
Worker SRV/DNS/connectivity works. Never log raw driver errors/URIs while diagnosing.

## 3. User migration, roles and cleanup

Back up and audit users before rollout. Ensure case-insensitive unique email index
`users_email_unique` can be built; resolve duplicate legacy emails manually. The new
`users_clerk_id_unique` is a partial unique index on string `clerkUserId`, allowing
unlinked legacy documents to coexist. Audit duplicate/malformed Clerk IDs before setup.
Index failures intentionally fail requests rather than silently disabling uniqueness.

For first sign-in:

1. Verify the Clerk session signature, issuer, time claims, user/session subject and `azp`.
2. Look up the MongoDB user by `clerkUserId`. Existing linked users keep DB role/status.
3. If unlinked, fetch the user through Clerk Backend API and require a **verified primary
   email**. Never trust arbitrary token email/role or client `unsafeMetadata`.
4. Match normalized email with case-insensitive collation. Link only if still unclaimed,
   using a conditional atomic update. Keep MongoDB `_id`, role, status and domain references.
   An email already claimed by a different Clerk user returns 409, never reassigns.
5. Otherwise provision a new patient. New doctors can be provisioned with trusted Clerk
   `publicMetadata: { "careSlotRole": "doctor" }` set by an administrator BEFORE first sync.
   It is not a patient-editable registration field. For existing users, update the DB role
   through authorized operations; subsequent metadata never overwrites DB decisions.
6. Admin is never granted from metadata. Promote only an explicitly verified account's
   MongoDB role through trusted administration. There is no public admin signup.

Do not delete app user documents to suspend accounts (use `isActive: false`). Never replace
user IDs with Clerk IDs in profiles/appointments/reviews. No domain data migration is needed.
App profile name/phone/city remain in MongoDB; changing the Clerk email does not silently
relink another record or overwrite app contact information. Re-link/email reconciliation
requires a reviewed support operation.

**Credential-data cleanup:** code no longer reads/writes old credentials, but it cannot
claim to erase existing Atlas data without running a migration. After backups, testing
verified-email linking, and Clerk cutover, run this controlled cleanup in the correct DB:

```js
// Run privately with your administrative migration connection, not in the browser.
db.users.updateMany({}, { $unset: { passwordHash: "" } })
```

Delete obsolete deployed custom auth secrets, revoke old sessions by deploying the removed
endpoints, and clear old site storage during the cutover. No runtime legacy-storage key
reader or compatibility password login remains. Passwords are not imported into Clerk;
users must create/verify their Clerk identity or use Clerk's configured recovery/invitation flow.

## 4. Verification commands and live safety

`npm run check` runs unit/contract tests, frontend production build, dev/prod Worker dry
runs and `check:clerk-runtime` (the real workerd runtime with offline synthetic RSA keys).
The runtime harness adds no route or bypass to the production application. Unit DB doubles
exercise linking races/roles, not real Atlas unique enforcement or transaction behavior.

Non-destructive smoke: running Worker + `CLERK_TEST_PATIENT_TOKEN` from a real disposable
Clerk session, supplied privately in the environment:

```sh
npm run test:integration -w worker
```

Atomic booking verifier: use ONLY an isolated staging database and disposable Clerk users.
Running Worker and script MUST target the same database. Supply fresh real session JWTs
privately as `CLERK_TEST_DOCTOR_TOKEN` and `CLERK_TEST_PATIENT_TOKEN` (no JWT template).
Provision a doctor with no existing profile and patient with no existing appointments.
Both must be active with correct DB roles. Tokens are short-lived; rerun with fresh ones
if they expire. The verifier deliberately requires these real sessions; it cannot manufacture
credentials or mint custom tokens.

```sh
LIVE_DB_TESTS=1 npm run verify:live -w worker
```

It initializes schema/indexes/default specialties, creates disposable doctor/domain data,
approves that test doctor, races bookings (201 + 409), tests reschedule collision preservation,
cancel/rebook, and DB suspension against an existing Clerk session. Domain test data is
cleaned afterward. Clerk-linked app users are retained/reactivated; remove disposable users
from Clerk and MongoDB yourself after inspection. Abrupt termination may require manual
cleanup/reactivation. Never run this against real accounts or populated production DBs.
Exit 2 means prerequisites blocked; exit 1 means test/cleanup failure; exit 0 means success.
No live success has been claimed in this sandbox.

Occupied-slot partial index uses explicit `$in` statuses: pending, confirmed, completed,
no_show. Cancelled frees a slot. MongoDB partial `$nin` is unsupported. Retain validators,
canonical ObjectId fields and transactional appointment writes. Inspect real indexes and
appointments validator with mongosh before release; do not mask conflicts or fake persistence.

## 5. Production

Set exact `ALLOWED_ORIGINS`, production DB name and the desired Worker name in
`worker/wrangler.toml`'s explicit production environment. Then, from `worker/`:

```sh
npx wrangler secret put MONGODB_URI --env production
npx wrangler secret put CLERK_SECRET_KEY --env production
npx wrangler secret put CLERK_PUBLISHABLE_KEY --env production
npx wrangler secret put CLERK_ISSUER_URL --env production
# Optional:
npx wrangler secret put CLERK_JWT_KEY --env production
```

From root, `npm run check`, then intentionally `npm run deploy -w worker`. Dry runs do
not deploy. Local `.dev.vars` is not a durable vault and does not provision production.
Cloudflare Pages: build `npm run build -w client`, output `client/dist`, Node 22;
set public `VITE_CLERK_PUBLISHABLE_KEY` and `VITE_API_URL` before building. SPA fallback
must cover nested `/login/*`, `/register/*`, `/dashboard`, `/profile` and `/admin`.

## 6. Dependency and runtime caveats

The requested `@clerk/clerk-react` package is deprecated upstream in favor of
`@clerk/react`; migration to the renamed SDK should be a reviewed follow-up.
`@clerk/backend` currently pulls standardwebhooks → @stablelib/ed25519 with two moderate
npm audit findings. `npm audit fix` did not resolve these within installed constraints.
CareSlot does not use webhook verification, but that is not a waiver: review/upgrade
upstream before production sign-off; no risky major transitive override was applied.

Wrangler still warns about the `whatwg-url` default export shim in the MongoDB driver
chain. Bundling succeeds; this warning is not suppressed or claimed resolved. Real Atlas
SRV/DNS/transaction checks are still needed. The MongoDB client stays request-scoped:
AsyncLocalStorage owns per-request clients/promises, closed in finally. Index initialization
may repeat per request, with latency/privilege cost until migrations are separated.

## 7. Mian's live acceptance checklist

- [ ] Rotate exposed Atlas secrets; configure matching Clerk test/staging/prod instances.
- [ ] Actual Clerk signup/verified email/signin/recovery and sign-out work in browser.
- [ ] Unlinked legacy patient/doctor/admin links once, keeps `_id`, role, schedules and history.
- [ ] Wrong issuer/party/expired tokens blocked, unverified primary email cannot link.
- [ ] Doctor metadata policy works before first sync; unsafe metadata cannot elevate roles.
- [ ] DB role change/suspension immediately affects existing sessions; no stale admin access.
- [ ] Profile saves/reloads; only allowed fields are writable; old credential fields cleaned.
- [ ] Clerk cross-tab session switching/logout/expiration and API refresh work without stored app tokens.
- [ ] Health 200 on actual Worker/Atlas; repeated/concurrent session/discovery/history calls do not hang.
- [ ] Unique Clerk/email indexes and occupied-slot index/validator verified in real DB.
- [ ] Live verifier succeeds: exactly one booking 201 and one 409; failed reschedule preserves original.
- [ ] Doctor schedule/queue/status/notes/follow-ups and patient history/reviews work end-to-end.
- [ ] Admin verification/specialties/appointments/users/analytics work; self-suspension stays blocked.
- [ ] Direct SPA routes and Clerk multi-step nested routes survive refresh on Pages.
- [ ] Mobile filters/cards/dialog focus, scrolling, Escape/backdrop and appointment CTAs work.
- [ ] Production origins/CORS/Clerk settings reviewed, dependency findings addressed,
      abuse controls/rate limits, backups, monitoring, CSP and healthcare privacy reviewed.

**Do not label production ready until pending live items pass.**

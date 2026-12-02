# CareSlot — Local Setup, Live DB Verification & Deployment

**Release status:** code/tests/builds are checked; real Atlas and browser acceptance
are not yet signed off. Do not interpret a Worker dry-run as a production deployment.
Phase reports retain historical context; this guide supersedes earlier setup/deploy commands.

## 1. Rotate credentials first

Mian: rotate the Atlas password previously pasted into chat. Use a new least-privilege
database user, URL-encode its password in the URI, and never share the URI/JWT secret
in chat, logs, screenshots or Git. Generate a fresh production JWT secret; rotating it
invalidates all existing tokens. Local `.dev.vars` is ignored and not a durable secret vault:
keep secrets in your own secure environment and Cloudflare secrets.

```sh
nvm use                  # Node 22; Node >=22.12 required
npm ci
cp worker/.dev.vars.example worker/.dev.vars  # only on a new machine; don't overwrite configured values
cp client/.env.example client/.env
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Put the generated secret privately in `worker/.dev.vars` (do not commit):

```dotenv
MONGODB_URI=mongodb+srv://YOUR_USER:YOUR_ENCODED_PASSWORD@YOUR_CLUSTER.mongodb.net/?retryWrites=true&w=majority
MONGODB_DB_NAME=careslot_verification_test
JWT_SECRET=YOUR_RANDOM_SECRET_AT_LEAST_32_CHARACTERS
ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Use Atlas MongoDB **6.0+**, with replica-set/transaction support. The application needs
reads/writes and its initializer currently needs createCollection/createIndex/collMod
permissions. For a production least-privilege split, run migrations separately and review
how automatic initialization is configured before reducing privileges. Do not disable
validation or bypass it in normal application writes.

Atlas Network Access must allow the actual runtime. Local IP allowlisting and deployed
Workers' dynamic egress differ; don't blindly open the database to the internet. If your
architecture requires broad network access, perform an explicit security review, use
strong unique SCRAM credentials and least privilege. Never disable TLS verification.

## 2. Start locally

From repository root (starts both frontend and API):

```sh
npm run dev          # frontend :5173 + Worker :8787; stop both with Ctrl+C
# Advanced: separate terminals: npm run dev:worker and npm run dev:client
```

Client `VITE_API_URL` defaults to `/api`. Vite proxies it to Wrangler **inside the server**,
so a remote preview browser never calls its own localhost. For direct local calls only,
you can set `VITE_API_URL=http://127.0.0.1:8787/api`. Do not use localhost in production.

```sh
curl -i http://127.0.0.1:8787/api/health
npm run check       # all tests + frontend build + both Worker dry-runs
npm audit
```

Health must return **200** with `database: connected` before live testing. **503** is a
real dependency/configuration failure, not a healthy mode or an invitation to mock storage.

- `ECONNRESET`: investigate sandbox/egress policy, Atlas network access, TLS and credentials.
- Worker `EBADQUERY`: investigate Workers SRV/DNS behavior/connectivity in the actual target
  runtime. Node DNS resolution succeeding is not proof that Worker SRV works.
- Auth `503` with config error: verify MONGODB_URI/DB name/JWT secret and initializer privileges.
- Do not print raw driver errors or real URIs into shared output while diagnosing.

## 3. Verify the real schema and collision behavior

Use an **isolated test database**, never a populated production database. The running
Worker and verifier MUST use exactly the same Atlas URI/database. This script initializes
schema/indexes/default specialties, creates disposable users/profile/schedules/appointments,
and cleans its own generated records; it intentionally leaves schema/index/default specialties.
Abrupt termination can leave disposable records, so inspect the test database afterward.

```sh
# worker/.dev.vars must point to the SAME isolated DB as the running Worker
LIVE_DB_TESTS=1 npm run verify:live -w worker
# Optional Worker base override (do not append /api):
# TEST_API_URL=https://YOUR-STAGING-WORKER.workers.dev LIVE_DB_TESTS=1 npm run verify:live -w worker
```

Without opt-in it exits 2 without modifying DB. With unavailable Worker/health it also
exits 2, before creating accounts. Exit 1 is a verification/cleanup failure; exit 0 is
success. This script is not a substitute for the browser/doctor/admin checks below.

It checks:
- Seven index definitions: keys, unique flags, occupied-slot partial filter, email collation;
  appointments validator required status and error enforcement.
- Real patient/doctor registration, profile, schedule and controlled test-doctor approval.
- Two simultaneous same-slot requests: **one 201, one 409**, never two successes.
- Reschedule collision returns 409 and leaves the original slot unchanged.
- Cancellation releases a slot, allowing a new 201 booking.
- Suspension blocks `/auth/me` using an existing JWT and blocks correct-password login.

The script's success path is **not verified in the sandbox**: health is still 503.

You can independently inspect Atlas using mongosh (supply credentials privately):

```js
use('careslot_verification_test')
db.users.getIndexes()
db.doctor_profiles.getIndexes()
db.doctor_schedules.getIndexes()
db.appointments.getIndexes()
db.reviews.getIndexes()
db.specialties.getIndexes()
db.getCollectionInfos({name: 'appointments'})[0].options
```

Expected occupied-slot index: unique doctorId/appointmentDate/startTime with
`status: { $in: ['pending','confirmed','completed','no_show'] }`. MongoDB partial
indexes do not support `$nin`. The appointments validator restricts status to those
values plus cancelled. All IDs must use the canonical ObjectId references; audit/migrate
legacy `date` fields, duplicates, unknown statuses and malformed reviews before setup.
No automatic destructive repair exists. A new schema/index definition must be deployed
intentionally if canonical statuses change.

## 4. Configure production Worker and frontend

Production config is explicitly separated in `worker/wrangler.toml`:

- `[env.production]` uses Worker name `careslot-api-production`.
- Set production MONGODB_DB_NAME and exact ALLOWED_ORIGINS in `[env.production.vars]`.
- ALLOWED_ORIGINS starts empty, intentionally blocking cross-origin browser reads until
  configured, e.g. `https://YOUR-PAGES.pages.dev,https://care.YOUR-DOMAIN`.
- Origins must be exact http(s) origins with no path/trailing slash/userinfo/wildcard.
  Development fallback origins are not used when ENVIRONMENT=production.
- CORS is NOT authentication: non-browser callers can still reach public endpoints.
  All private endpoints retain server-side auth/roles regardless of origin.

From `worker/`, provision production secrets separately:

```sh
npx wrangler login
npx wrangler secret put MONGODB_URI --env production
npx wrangler secret put JWT_SECRET --env production
```

Do not paste secret values into commands with shell history or store them in TOML.
`.dev.vars` is local-only; do not assume it provisions production secrets.

From repository root:

```sh
npm ci
npm run check
npm run deploy -w worker             # explicitly --env production; uploads a real Worker
```

`npm run check:worker` explicitly targets the top-level development config;
`npm run check:production` dry-runs production. Neither deploys anything.

For Cloudflare Pages:
- Root directory: repository root.
- Build command: `npm run build -w client`.
- Output directory: `client/dist`.
- Set public build-time `VITE_API_URL=https://YOUR-PRODUCTION-WORKER.workers.dev/api`.
- Build Node version: 22. Include both actual custom/Pages frontend origins in Worker CORS.
- The included `client/public/_redirects` enables direct `/login`, `/dashboard`, `/admin` loads.
- VITE variables are public. Never put MongoDB/JWT secrets in them.

After deployment verify health 200 and actual frontend-origin OPTIONS requests,
then repeat real smoke and browser acceptance in staging before public sign-off.

## 5. Dependency warning finding

Current Wrangler 4.170.0 dry-run warns:

`Import "default" will always be undefined ... unenv/.../whatwg-url/index.mjs`.

Traced chain: official mongodb 6.22.0 → mongodb-connection-string-url → CommonJS
`require('whatwg-url')`; Wrangler/unenv creates a require alias around its ESM shim.
That shim exports URL/URLSearchParams but no default; its generated compatibility
wrapper probes the default export. The inspected MongoDB connection-string parser
uses named URL/URLSearchParams. Bundling completes, but **we have not proven every
runtime path**, and live Worker MongoDB SRV/connectivity is still blocked.

The warning is deliberately **documented, not hidden**: no edits to node_modules,
unsafe blanket aliases, Node-driver replacement or broad log suppression. Revisit
Wrangler/unenv updates in a controlled branch with live URI parsing/DNS/transaction
regression tests before declaring it resolved. The optional local Request.cf metadata
fetch warning is a separate network restriction, not proof of database access.

Clean npm ci also reports the transitive `node-domexception` deprecation; it is not an
npm audit vulnerability. The compatible ws override remains; npm audit currently has
zero findings, which is not a blanket security guarantee.

## 6. Mian's final acceptance checklist

### Real database / server
- [ ] Rotate chat-exposed/test Atlas password; use separate staging/production users/DBs/JWT secrets.
- [ ] Health 200 from Node/local Worker AND deployed staging Worker; schema/indexes confirmed.
- [ ] Live verifier exits 0; inspect that disposable records were cleaned up.
- [ ] Simultaneous same-slot booking yields exactly one 201/one 409; overlapping changed-grid slots blocked.
- [ ] Cross-patient/cross-doctor reads/writes denied without exposing record contents.
- [ ] Suspend each role; correct-password login and old-token protected calls fail; reactivation works.
- [ ] Doctor queue status/date filters, notes set/clear, follow-up set/null/omitted semantics verified.
- [ ] Confirmed-only status transitions; finalized repeats rejected; cancellation releases slot.
- [ ] Completed-only reviews, duplicate concurrent review 409; distinct concurrent reviews give exact average/count.
- [ ] Admin approve/reject updates discovery; inactive specialties block submissions; self-suspension 409.
- [ ] Analytics matches known staging data, empty dataset is zero; understand current-specialty/all-time metrics.
- [ ] Public doctor/review responses exclude contact/clinical data; no passwordHash/secret in any response.

### Browser / deployment
- [ ] Direct load/refresh of /login, /register, /dashboard, /admin works on deployed Pages.
- [ ] Role redirects, logout, cross-tab sign-out and localStorage.clear work.
- [ ] Expired/suspended sessions stop operations; transient 503 offers retry without fake login.
- [ ] Network failures time out cleanly; no frontend request targets localhost in production.
- [ ] Mobile filters/forms/tables, confirmation buttons and keyboard navigation work.
- [ ] 409 booking refresh requires a fresh slot selection and preserves original reschedule record.
- [ ] Doctor notes are visibly shared with patient; public review privacy warning is clear.
- [ ] Admin list/KPI refresh, user toggles and specialty creation/edit/disable work end-to-end.
- [ ] CORS allows only intended deployed origins; unknown origins receive no allow-origin header.
- [ ] Add/review production abuse controls/rate limiting, CSP/XSS strategy for localStorage JWTs,
      backups/monitoring, credential management and healthcare privacy/audit requirements.

**Do not label production ready until the unchecked live items pass.** Password recovery,
email verification, MFA, immutable clinical audit logs, regulatory compliance certification
and distributed auth rate limiting were not silently added by Phase 6.

## Runtime lifecycle correction: MongoDB request scope

The connector no longer caches live MongoDB clients across Worker fetches. Use the
latest code when testing the first-success/subsequent-hang problem. A per-request
AsyncLocalStorage context owns connection promises, DB handles and pools; they are
shared only inside that request and closed in finally before returning. Transactions
remain entirely within their owning request. No promise-warning compatibility bypass
was added. Standalone scripts may still call `ensureIndexes(db)` with their own client;
application `getDatabase` must run through the installed request middleware.

Earlier phase reports' warm-isolate client-cache descriptions are historical, not the
current implementation. Schema/index setup can now repeat between requests; account
for that cost and permissions until migrations are separated deliberately. Acceptance
must include repeated and concurrent register/login/me/discovery/history requests
against real Atlas after a full Worker restart, with no cross-request/hung warnings.

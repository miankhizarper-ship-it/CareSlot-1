# CareSlot-1

## Start here — final setup and release checks

**[Local Setup, Live DB Verification & Deployment Guide](docs/DEPLOYMENT.md)**

Use Node 22 (`nvm use`), then `npm ci`. Configure private `worker/.dev.vars` from
its example, run `npm run dev` to start both frontend and Worker.
Run `npm run check` for all tests, client build and both Worker dry-runs.
Production deploy is now explicit: `npm run deploy -w worker` targets `production`;
provision secrets with `--env production` and configure that environment's CORS first.
Rotate any password previously shared in chat. Live Atlas/browser acceptance is still
pending; see the guide and `PHASE_6_COMPLETION_REPORT.md` before release.

The sections below preserve phase-by-phase history. For current environment/deploy
commands, the guide above takes precedence over older examples.

CareSlot — Phase 1: project foundation, MongoDB connection and authentication.

This phase contains real MongoDB-backed user registration/login and role-aware React
portal shells. Appointment booking, doctor profiles/verification, schedule generation,
and analytics are deliberately **not** implemented.

## Requirements

- Node.js 22.12+ (tested: 22.22.3), npm 10+
- A real MongoDB Atlas deployment and least-privilege database credentials
- Atlas network access permitting your development machine / deployed Worker
- Cloudflare account only when deploying (not needed for local Wrangler development)

## Structure

```text
.
├── package.json                 # npm workspaces + scripts
├── package-lock.json
├── .gitignore
├── client/
│   ├── .env.example
│   ├── package.json
│   ├── index.html
│   ├── vite.config.js           # same-origin /api proxy; preview host support
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── public/_redirects        # SPA fallback for Cloudflare Pages
│   └── src/
│       ├── main.jsx             # route table and role guards
│       ├── styles.css
│       ├── auth/AuthContext.jsx # token state, session restoration, sign out
│       ├── lib/api.js           # centralized JSON API client
│       └── pages/
│           ├── AuthPage.jsx     # login and registration
│           └── Dashboard.jsx    # patient/doctor/admin placeholder shells
└── worker/
    ├── package.json
    ├── wrangler.toml            # nodejs_compat enabled
    ├── .dev.vars.example
    ├── src/
    │   ├── index.js             # Hono API, CORS, error handling, auth routes
    │   ├── db/mongo.js          # cached client/database + ensureIndexes
    │   ├── lib/auth.js          # PBKDF2, HS256 JWT, safe user serialization
    │   ├── lib/validation.js    # Zod schemas
    │   └── middleware/auth.js   # authentication + reusable requireRole guard
    └── test/auth.test.js        # unit / in-process HTTP contract tests
```

JavaScript/JSX is used consistently. Fonts are bundled locally through Fontsource;
no Google Fonts or image-service requests are needed.

## Local setup

```sh
npm ci
cp worker/.dev.vars.example worker/.dev.vars
cp client/.env.example client/.env
```

Edit **worker/.dev.vars locally**, never commit secrets:

| Variable | Required | Meaning |
|---|---|---|
| `MONGODB_URI` | Yes | Atlas connection string; URL-encode password characters |
| `MONGODB_DB_NAME` | Yes | Database name (default Wrangler config: `careslot`) |
| `JWT_SECRET` | Yes | Random secret at least 32 characters, not the example placeholder |
| `ALLOWED_ORIGINS` | For cross-origin clients | Comma-separated exact frontend origins, no trailing slash |
| `VITE_API_URL` (client) | No | Defaults to `/api`; production Worker API base or local proxy |

Generate a secret locally, for example:

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

In separate terminals at the repository root:

```sh
npm run dev             # starts frontend :5173 and Worker :8787 together
# Optional separate terminals: npm run dev:worker and npm run dev:client
```

Open `/login` or `/register` on the frontend. Without real database credentials,
the UI runs but account operations do not succeed; `/api/health` returns **503**.
There is no mock persistence, demo credential or hidden localStorage user fallback.

### API URL and previews

By default browser requests use **same-origin `/api`**, and Vite proxies them to
`http://127.0.0.1:8787` inside the development machine. This intentionally avoids
browser-facing localhost calls that fail in remote previews. To call Wrangler
directly on your own machine, set `VITE_API_URL=http://127.0.0.1:8787` (or add `/api`).
Only the development proxy uses loopback; production needs a deployed Worker URL,
e.g. `VITE_API_URL=https://YOUR-WORKER.workers.dev/api`, or an equivalent same-origin
reverse proxy. Vite environment variables are public build-time values, never secrets.

## API contract

All responses are JSON: `{ success: true, data: ... }` or
`{ success: false, error: "..." }`. Health failure also includes safe status data.

| Method | Path | Access / result |
|---|---|---|
| GET | `/api/health` | Public; pings MongoDB. 200 connected; 503 unavailable |
| POST | `/api/auth/register` | Public; 201 with `{ token, user }` |
| POST | `/api/auth/login` | Public; 200 with `{ token, user }` |
| GET | `/api/auth/me` | Bearer JWT; 200 with `{ user }`; missing/invalid/expired token 401 |

Registration body:

```json
{
  "name": "Example Patient",
  "email": "patient@example.com",
  "password": "a-long-unique-password",
  "role": "patient",
  "phone": "+92 300 1234567"
}
```

- `name`: trimmed, 2–100 characters.
- `email`: trimmed/lowercased, valid email, max 254 characters.
- `password`: 8–128 characters for registration; not trimmed.
- `role`: defaults to `patient`; only `patient` and `doctor` are publicly accepted.
- `phone`: optional, max 30 characters, digits and common telephone punctuation.
- Malformed JSON, missing/invalid fields or extra fields: **400**.
- Duplicate email, including concurrent inserts / differently cased email: **409**.
- Invalid login or inactive account: **401**, generic credentials error.
- Oversized requests (>16 KiB): **413**.
- Unexpected database/configuration errors: **503**, no internal details exposed.

Login accepts only `email` and `password`. Safe user fields are `id`, `name`,
`email`, `role`, `phone`, `createdAt`; never `passwordHash`.

### Connection, indexes and authentication

- Official MongoDB driver, one reusable client per warm Worker isolate, small bounded
  pool and cached database handles. Connection failures reset the cached client.
- `ensureIndexes` lazily initializes the unique `users.email` index before auth
  queries; concurrent initialization shares one promise and failures can retry.
  Emails are normalized on write; index collation is also case-insensitive.
- Web Crypto PBKDF2-SHA256: per-password random 16-byte salt, 100,000 iterations
  (compatible with Workers' PBKDF2 ceiling), 256-bit hash, constant-work comparison.
- HS256 JWT with issuer, audience, subject, issued-at and one-hour expiration.
- `/me` loads the current user from MongoDB, checks `isActive`, and returns the
  **current database role**, not a client-supplied role.
- Client stores only the JWT in localStorage, revalidates with `/me` on startup,
  synchronizes sign-out across tabs, and clears invalid sessions. Transient server
  failures offer retry instead of pretending the user is authenticated.
- LocalStorage tokens are accessible to scripts: production should evaluate an
  HttpOnly-cookie design and stricter CSP/XSS protections. Sign-out removes the
  local token; existing JWTs expire after one hour (no refresh/revocation service).

## Frontend routes

| Path | Behavior |
|---|---|
| `/` | Redirects to login (existing users continue to their portal) |
| `/login` | Email/password sign in |
| `/register` | Patient/doctor registration |
| `/dashboard` | Protected patient or doctor account shell |
| `/admin` | Protected admin shell; non-admins redirected to dashboard |

Admins visiting `/dashboard` are routed to `/admin`. Route guards are UX only;
protected server endpoints must always use `requireAuth` and (where appropriate)
`requireRole`. Phase 1 has no admin-data API routes.

### Admin provisioning

There is deliberately **no public admin registration** and no default admin password.
To test the admin shell, register an ordinary account, then a trusted operator can
promote that account directly in Atlas using the authorized database console:

```js
db.users.updateOne(
  { email: 'your-verified-operator@example.com' },
  { $set: { role: 'admin' } }
)
```

Use your actual verified account email and the configured database. Sign out/in
after promotion. Never expose this operation as an unprotected API or frontend control.

## Checks

```sh
npm test                # Node tests, no live database needed
npm run test:integration -w worker # running Worker + real Atlas; exit 2 if DB unavailable
npm run build           # client production build
npm run check:worker    # Wrangler deployment bundle dry-run, no deployment
npm audit               # dependency security audit
```

The tests use a tiny test double only for the index helper contract; no fake database
is wired into the application. Positive persistence and duplicate-insert integration
checks require real Atlas. See `COMPLETION_REPORT.md` for executed results and limitations.

## Cloudflare deployment notes

From `worker/`:

```sh
npx wrangler secret put MONGODB_URI
npx wrangler secret put JWT_SECRET
```

Set `MONGODB_DB_NAME` and exact deployed frontend `ALLOWED_ORIGINS` in Wrangler config,
then `npm run deploy -w worker`. Never put real secrets in `wrangler.toml`.
Deploy `client/` with build command `npm run build -w client`, output `client/dist`
when building from the repository root; configure `VITE_API_URL` before building.
The included `_redirects` provides the Pages SPA fallback.

Before production: validate Atlas connectivity in the actual Worker runtime,
configure Atlas network access carefully, add distributed authentication rate limiting /
abuse controls, and review operational logging, password recovery, email verification
and token lifecycle policies. These are not implemented in this foundation phase.

## Phase 2 — doctor profiles, weekly schedules and slot previews

See `PHASE_2_COMPLETION_REPORT.md` for verification results. Phase 1 notes above
are retained as history; doctor profile/schedule tools now replace the doctor placeholder.

### New endpoints

- `GET /api/specialties`: active specialties, seeded when empty.
- `POST /api/specialties`: admin only; `{ "name": "Dentist", "slug": "dentist" }`.
- `GET /api/doctors/me`: doctor only; `{ profile: null }` before first save.
- `PUT /api/doctors/me`: doctor only; full profile replacement fields:
  `specialtyId`, `clinicName`, `city`, `bio`, `experienceYears`, `consultationFee`.
  Specialty must be active. Saves always reset verification to `pending`.
- `GET /api/doctors/me/schedule`: doctor only; seven disabled defaults if not saved;
  404 until profile exists.
- `PUT /api/doctors/me/schedule`: doctor only; `{ days: [...] }` containing exactly
  seven unique days. Each day: `dayOfWeek` (0=Sunday through 6=Saturday), `enabled`,
  `startTime`, `endTime`, `slotDurationMins` (15/20/30/45/60). Enabled windows must
  fit at least one full slot. Disabled days still require well-formed time strings.
  Writes use an Atlas multi-document transaction so a week is committed together.
- `GET /api/doctors/:doctorId/slots?date=YYYY-MM-DD`: public informational availability.
  **doctorId always means `doctor_profiles._id`, not users._id.** Returns slot objects
  with `startTime`, `endTime`, `available`, `reason`; metadata includes verification,
  clinic, fee and `Asia/Karachi` timezone. `slots` never advertise an unapproved
  doctor as available; `candidateSlots` expose calculated preview availability for
  the doctor's preview UI. No patient identity or appointment details are returned.

### Database setup and compatibility

Index initialization now installs all six indexes (including the existing email
index), seeds four specialties when empty, and configures an appointments validator.
The database user needs `createCollection`, `createIndex` and `collMod` privileges
in addition to application reads/writes. In production, consider a separately privileged
migration step; setup currently runs once per database handle per isolate and retries
on errors. A failure is fail-closed (503); it is never silently ignored.

**MongoDB does not support `$nin` in a partial index.** The appointments unique
index therefore uses `$in: ['pending','confirmed','completed','no_show']` and an
appointments collection validator restricts status to those values plus `cancelled`.
This makes all allowed non-cancelled statuses occupy the unique
`{ doctorId, appointmentDate, startTime }` key. Requires MongoDB 6.0+ (for partial
index `$in`) and a transaction-capable Atlas cluster. Add any future non-cancelled
status to both the validator and index via a deliberate migration before using it.
The validator requires ObjectId doctorId and string date/time; all future booking
writes must use this canonical shape and actual calendar-date validation.

Existing installations must audit/migrate legacy `date` fields to `appointmentDate`,
string IDs to ObjectIds, missing/unknown statuses, and duplicate active slot keys
before enabling this setup. No destructive auto-cleanup or index dropping is performed.
Existing invalid documents are not retroactively repaired by `collMod`; conflicting
records can make initialization fail until an operator fixes them. Credentials
must not have `bypassDocumentValidation` in normal application flows.

The unique index guarantees identical start-key exclusion, not arbitrary interval
overlap. The slot read path also rejects overlapping stored intervals when `endTime`
is present, but a future booking implementation must revalidate changed schedules
and use stronger interval locking if it permits variable/overlapping starts.
There is no appointment write API in Phase 2.

## Phase 3 — discovery, booking and patient appointments

Patient `/dashboard` now contains **Find a doctor** and **My appointments** tabs.
Doctor and admin experiences remain separate. See `PHASE_3_COMPLETION_REPORT.md`.

### Discovery

`GET /api/doctors` supports:

- `specialty`: ObjectId, exact slug or specialty name (case-insensitive text).
- `city`: exact case-insensitive city.
- `maxFee`: finite numeric upper bound, 0–1,000,000 PKR.
- `q`: literal case-insensitive substring across doctor name, clinic, bio or specialty.
- `date`: optional calendar date `YYYY-MM-DD`; adds `availableSlotCount`, **does not
  filter away doctors with zero slots**.
- `page`: positive page number, default 1; 20 doctors/page with `hasMore`.

Only approved doctors with active doctor user accounts and active specialties are
returned. Public projection includes rating summary (defaults 0 when absent), never
email/phone/password or clinical data. Regex inputs are escaped, not executed as user regexes.

`GET /api/doctors/:doctorId` returns an approved doctor's public fields and weekly
schedule summary. IDs always mean `doctor_profiles._id`.

### Patient API

All appointment endpoints require a current authenticated **patient** account.

```text
POST  /api/appointments
GET   /api/appointments/my
PATCH /api/appointments/:id/cancel
PATCH /api/appointments/:id/reschedule
```

Booking JSON:

```json
{
  "doctorId": "YOUR_DOCTOR_PROFILE_OBJECT_ID",
  "appointmentDate": "2030-01-07",
  "startTime": "09:00",
  "reason": "Routine consultation"
}
```

The date is an example: use a future scheduled date. The server computes `endTime`,
sets `patientId`, `confirmed` status and timestamps; client-supplied ownership/status/
endTime fields are rejected. Reason is trimmed and must contain 1–1000 characters.

Reschedule accepts only `{ "appointmentDate": "2030-01-08", "startTime": "09:20" }`.
Cancel needs no body. Both mutations require ownership and confirmed status; another
patient's ID returns 404, not their appointment details. This phase implements no
2-hour cutoff: confirmed appointments may be cancelled, and rescheduled to a valid
future slot. Rescheduling keeps the same appointment ID and does not cancel the old
appointment first. On failure the original confirmed appointment stays unchanged.

`GET /api/appointments/my` is scoped by patientId and enriched with doctor name,
specialty, clinic and **current** consultation fee, sorted descending by date/time.
The frontend shows upcoming confirmed appointments in ascending order, separately
from past/cancelled entries. No payment or fee snapshot is promised by this phase.

### Atomicity and collision behavior

Booking and reschedule use MongoDB transactions. Each first writes a private
`bookingRevision` counter on the doctor profile, a shared serialization point. Phase 2
weekly schedule transactions now write that same counter before changing rules.
Profile edits already write the same profile document. Transaction retries therefore
re-read schedules and occupied appointments after conflicting doctor writes; this
also protects against overlapping variable intervals from changed schedules.

The existing Phase 2 partial unique index remains the final database-level guard for
identical `(doctorId, appointmentDate, startTime)` keys. Duplicate-key error 11000,
or an occupied slot found during validation, returns **409** with:

> This time slot has just been booked. Please select another slot.

Cancellation is a single conditional `findOneAndUpdate` on appointment ID, patientId
and confirmed status. Reschedule updates the existing document in the transaction;
failed/conflicting transactions cannot release the original slot. Slot candidates
are regenerated server-side in Asia/Karachi, require a valid schedule/grid, exclude
past times, and subtract all non-cancelled appointment intervals. The UI refreshes
slots after 409 and requires another selection.

These guarantees depend on all application schedule/booking writers using the same
protocol and on Atlas transaction support. Direct out-of-band database writes can
bypass application overlap checks; the unique start-key guard still applies. A
schedule change does not automatically move existing bookings. Phase 1/2 setup
privileges, MongoDB 6.0+ requirement and migration warnings still apply.

## Phase 4 — doctor queue, visit history and reviews

See `PHASE_4_COMPLETION_REPORT.md`. No Admin Control Panel or clinic-wide analytics
are implemented in this phase.

### Doctor-owned appointment endpoints

- `GET /api/appointments/doctor?view=today|upcoming|all&status=completed&date=2030-01-07`
  - Doctor role only; doctor profile resolved from the authenticated account, never
    a supplied doctorId. Defaults to today's Karachi-local calendar date.
  - Optional exact date overrides view; upcoming means today and later dates
    (including already elapsed appointments today). Status is optional.
  - Returns this doctor's appointments with patient name/email/phone, visit reason,
    notes, follow-up and review. Contact fields never appear on public doctor APIs.
- `PATCH /api/appointments/:id/status`, doctor role, body `{ "status": "completed" }`.
  Allowed transitions only: **confirmed → completed | cancelled | no_show**.
  Already-finalized transitions (including repeated identical updates) return 409.
  No time-of-visit gating is added: the owning doctor determines visit outcome.
  A doctor cancellation removes the appointment from the existing occupied-slot index;
  completed/no-show remain occupied, as required by the canonical status list.
- `PATCH /api/appointments/:id/notes`, doctor role:

```json
{ "doctorNotes": "Consultation summary and guidance", "followUpDate": "2030-01-14" }
```

Notes are trimmed, max 10,000 characters; empty string clears them. Notes can be
edited on confirmed/completed visits only; cancelled/no-show/pending return 409.
Omitting followUpDate preserves its value, null clears it, a real YYYY-MM-DD sets it.
No future-date restriction is imposed, so historical follow-up dates can be recorded.
**These notes are shared with the owning patient; they are not private clinician notes.**
Status/notes mutations include doctorId in the database filter. Unowned/missing
appointments return 404 without disclosing their content.

### Patient history and reviews

`GET /api/appointments/my` now returns `doctorNotes` (default empty), `followUpDate`
(default null), and `review` (rating/comment/createdAt or null), still scoped to the
logged-in patient. The client renders shared visit notes/follow-ups in My Appointments.

`POST /api/appointments/:id/review`, patient role:

```json
{ "rating": 5, "comment": "Helpful consultation" }
```

- Owned **completed** appointment only. Rating must be an integer 1–5; comment is
  optional, trimmed, max 2,000 characters. Extra ownership/doctor/status fields rejected.
- One review per appointment, backed by unique `reviews.appointmentId`. Duplicates
  return 409: `This appointment has already been reviewed`.
- Review insert and full doctor rating average/count recalculation occur in one Atlas
  transaction. A shared doctor-profile write serializes concurrent reviews, using the
  same write protocol as booking/schedule changes. Retries recalculate inside the
  retried transaction; failed transactions do not publish partial counters/reviews.
- Reviews are append-only in this phase: no edit/delete/moderation endpoints.
- Public discovery returns two latest reviews per doctor plus ratingAvg/reviewCount;
  doctor details return up to 20 latest reviews. Public review output contains only
  review ID, rating, comment and createdAt—no patient or appointment IDs, names,
  contact details, visit reason, notes or follow-up dates. Users are warned that
  comments are public and should not include medical/identifying information.

Index initialization now has seven indexes. Existing duplicate reviews must be
resolved by an operator before the new unique index can be installed; no destructive
cleanup occurs. Legacy reviews/counters are not backfilled automatically: a successful
review transaction recalculates the whole doctor's review set. Review records written
outside this application must use the canonical ObjectId references and numeric ratings.

Doctor queue and patient history are currently unpaginated; discovery review samples
are intentionally bounded. Follow-up dates are informational—not reminders or automatic
new appointments. There is no comprehensive EHR, clinical audit trail or regulatory
compliance certification implied by this feature set.

## Phase 5 — Admin Control Panel

The existing admin-only `/admin` route now hosts Analytics, Doctor Verification,
Appointments, Users and Specialties sections. See `PHASE_5_COMPLETION_REPORT.md`.

All `/api/admin/*` endpoints use the existing JWT authentication plus **database-current
admin role** guard. Missing/invalid credentials return 401, authenticated non-admins
return 403. There is still no public admin registration or role-change endpoint.

### Admin API

| Endpoint | Parameters/body |
|---|---|
| GET `/api/admin/doctors` | verificationStatus=pending (default)/approved/rejected/all, q, page |
| PATCH `/api/admin/doctors/:doctorId/verification` | `{ "status": "approved" }` or `{ "status": "rejected", "rejectionReason": "Optional explanation" }` |
| GET `/api/admin/specialties` | All active/inactive specialties |
| PATCH `/api/admin/specialties/:id` | One or more of name, normalized slug, isActive |
| GET `/api/admin/appointments` | status, date=YYYY-MM-DD, doctorId (profile ID), q, page |
| PATCH `/api/admin/appointments/:id/cancel` | No body; confirmed-only cancellation |
| GET `/api/admin/users` | q, role=patient/doctor/admin, isActive=true/false, page |
| PATCH `/api/admin/users/:userId/status` | `{ "isActive": false }` or true |
| GET `/api/admin/analytics` | All-time operational summary and breakdowns |

Creation remains `POST /api/specialties` (already admin-only). Admin lists for doctors,
users and appointments use 25-item pages plus `hasMore`; query text is literal,
regex-escaped and bounded. Search input is not interpreted as a regular expression.
Doctor search covers name/email/clinic/city; appointment search covers doctor/patient
name, patient email, clinic/specialty; user search covers name/email/phone.

Verification updates set verificationStatus, verifiedAt, verifiedBy and updatedAt.
Rejection reason is trimmed/max 1,000 characters; approval clears stale rejection
reasons. Pending/rejected doctors are excluded by existing public discovery and booking
checks. A later doctor profile save reverts verification to pending, as in Phase 2.
Suspending an account does not rewrite its role or delete appointments. Existing login
and protected middleware reject inactive accounts, including when using an old JWT.
Admins cannot suspend their own account (409); UI also disables that action. No
admin promotion/demotion flow or multi-admin quorum protection is introduced.

Admin appointment cancellation is conditional on confirmed status, releases the slot
through the existing partial unique index, and stores cancelledByAdminId plus updatedAt.
Missing resources return 404; finalized/repeated cancellation returns 409. No arbitrary
clinical status override is offered. Operational appointment oversight intentionally
excludes visit reason, doctor notes and follow-up dates; it is not a clinical-record browser.

Disabling specialties hides doctors in that specialty from discovery. Booking/reschedule
now also check the active specialty; disabling one does not cancel existing appointments.
Public slot previews can still show schedule candidates, but submissions revalidate.
As with prior phases, direct administration changes made concurrently with a booking
are not a global cross-resource locking protocol; operational follow-up may be needed.

### Analytics definitions

- totalAppointments and confirmed/completed/cancelled/no_show counts include all-time
  appointment documents; pending appointments contribute to total only.
- totalDoctors/approvedDoctorsCount/pendingDoctorsCount count doctor profile documents,
  including profiles whose account is suspended; totalPatients counts patient-role users.
- averageRating is the average of individual review ratings, not an average of doctor
  averages. Empty data returns zero counts/rating and empty tables, not fabricated data.
- topSpecialties ranks up to 10 specialties by appointment count and completed count,
  attributed to each doctor's **current** specialty (not a historical snapshot).
- doctorUtilization includes doctor name, specialty, clinic, total/completed/cancelled/
  no-show counts. `utilizationRate` = completed / total appointments × 100, explicitly
  labelled **completion rate**, not scheduled-capacity occupancy. `appointmentShare`
  = doctor appointments / platform total appointments × 100.

These queries are separate concurrent all-time aggregations, not a single point-in-time
snapshot; numbers can change during concurrent activity. No revenue/billing metrics
are inferred. Doctor utilization currently returns all profiles; larger installations
will need analytics pagination/index tuning/materialization. Existing malformed or
orphaned references should be repaired before operational reporting.

## Troubleshooting browser console errors

- React DevTools message: informational, not an application failure.
- The app now supplies `/favicon.svg`; hard-refresh to reload the favicon declaration.
- `npm run dev` starts both API and client. If you start only `npm run dev:client`,
  you must also start `npm run dev:worker` (or configure a deployed VITE_API_URL).
- An unreachable dev API returns actionable JSON **503**, rather than Vite proxy **500**.
- `worker/.dev.vars` is intentionally not in Git. On a new checkout copy the example
  and configure rotated Atlas credentials, database name and a random JWT secret privately.
- Missing configuration or unreachable Atlas still prevents real login/registration.
  Confirm `/api/health` returns 200 before testing successful authentication.

### Windows: missing private configuration / auth 503

From the project root in Command Prompt:

```bat
npm run setup:local
notepad worker\.dev.vars
```

Setup generates a random JWT secret locally and does not overwrite an existing file.
Replace MONGODB_URI's example with your real Atlas URI; keep the other entries and
save as `.dev.vars` (not `.dev.vars.txt`). URL-encode password punctuation and never
paste a Markdown/mailto link as the URI. Rotate passwords previously shared in chat.

Then run `npm run dev`. The launcher now stops early if `.dev.vars` is missing,
instead of starting a known-unconfigured auth API. The Windows launcher invokes npm
through Node without `shell: true`, avoiding DEP0190. Windows runtime testing is still
required; development here uses Linux.

Open `http://localhost:5173/api/health`: require HTTP 200 / database connected before
expecting registration or login to succeed. If it remains 503, inspect Atlas Network
Access, database-user permissions/credentials and Worker connectivity. Existence of a
config file alone does not prove a valid database connection. The React DevTools message
is informational; the documented whatwg-url warning is separate from missing config.

### Workers: first request works, later requests hang / return runtime 500

A successful first registration followed by cross-request promise warnings and
`Workers runtime canceled this request ... hung` is different from missing config.
MongoDB sockets/pools cannot be retained in isolate-global state across Worker requests.
The connector now uses AsyncLocalStorage request scope: parallel operations within one
API request share a client, but each new request gets its own connection; all clients
are closed before the request middleware completes, including failures. Poll monitoring
is used rather than retaining streaming monitors. This supersedes earlier phase notes
about warm-isolate client caching. Index initialization remains idempotent per database
handle and can run again in later requests (additional latency/DB setup calls).

Do not use `no_handle_cross_request_promise_resolution` as a substitute for fixing
request-owned I/O. The whatwg-url build warning is separate and still documented.
After updating, fully stop/restart Wrangler; hot reload is not a sufficient test of
old cached pools. Verify multiple sequential and parallel API requests locally with
real Atlas. Existing successfully created accounts should not be deleted: try login
with their original credentials; repeated registration with the same email should 409.
This runtime fix has unit/contract coverage and a Worker bundle check, but still needs
Windows + actual Atlas regression verification.

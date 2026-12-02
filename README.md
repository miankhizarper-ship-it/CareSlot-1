# CareSlot

React + Vite + Tailwind frontend, Hono Cloudflare Worker (`nodejs_compat`),
MongoDB Atlas, and **Clerk authentication**.

## Start here

See **[Local Setup & Deployment](docs/DEPLOYMENT.md)** and
**[Clerk Migration Report](CLERK_MIGRATION_REPORT.md)**.

```sh
npm ci
npm run setup:local
# Configure ignored worker/.dev.vars with MongoDB and Clerk settings.
# Copy client/.env.example to client/.env.local and set your Clerk publishable key.
npm run dev
```

Node >=22.12 required. The app deliberately shows a setup message if the frontend
Clerk publishable key is missing. There is no development auth bypass. Never commit
actual keys, connection strings, session tokens or private environment files.

## Authentication

- `/login/*` and `/register/*` render Clerk SignIn/SignUp. Clerk owns credentials,
  recovery, verification and session lifecycle; configure these in your Clerk instance.
- Each authenticated API call obtains a current Clerk session token through `getToken()`.
- `GET /api/session` verifies the token and returns `{ success: true, data: { user } }`.
- MongoDB users are linked by unique `clerkUserId`; only a verified primary email
  fetched from Clerk's authenticated Backend API can link an existing legacy user.
- Existing `_id`, role and suspension remain authoritative. New users default to
  patient; trusted Clerk `publicMetadata.careSlotRole = "doctor"` may provision a
  new doctor. Never use unsafe/client metadata for roles. Admin is assigned in DB only.
- `isActive: false` blocks protected actions immediately, even with a valid Clerk token.
- `GET/PUT /api/profile` reads/edits application name/phone/city. Login email is
  managed by Clerk; role and account status cannot be changed through this form.
- The custom password/JWT endpoints and local token storage are removed. Old sessions
  cannot be used. Existing database credential fields require the cleanup in the guide.

## Features preserved

- Specialty discovery, doctor profiles, verification and schedules; timezone-aware slots.
- Transactional booking/rescheduling with occupied-slot uniqueness and HTTP 409 conflicts.
- Doctor queue, visit status/notes/follow-ups; patient history and completed-visit reviews.
- Admin verification, specialties, appointments, users/suspension and analytics.
- Patient discovery filters, doctor/review and booking dialogs, appointment cards,
  sidebar controls, role-aware dashboards and profile editing.

All domain references remain MongoDB ObjectIds, not Clerk subject IDs. The request-scoped
MongoDB client lifecycle is retained; no cross-request pool/promise reuse is introduced.

## Configuration

| Location | Variable | Purpose |
|---|---|---|
| Client | `VITE_CLERK_PUBLISHABLE_KEY` | Your Clerk instance's public frontend key |
| Client | `VITE_API_URL` | Optional API base; default `/api` through Vite proxy |
| Worker | `CLERK_PUBLISHABLE_KEY` | Same Clerk instance as client |
| Worker | `CLERK_SECRET_KEY` | Private Clerk Backend API key (provisioning, JWKS) |
| Worker | `CLERK_ISSUER_URL` | Exact HTTPS Clerk issuer, without trailing slash |
| Worker | `CLERK_JWT_KEY` | Optional PEM public key for networkless signature verification |
| Worker | `ALLOWED_ORIGINS` | Exact frontend origins; also token authorized-party allowlist |
| Worker | `MONGODB_URI`, `MONGODB_DB_NAME` | Real Atlas connection and database |

## Checks

```sh
npm run check                 # unit/contract tests, build, both Worker dry runs, offline workerd Clerk test
npm audit
npm run test:integration -w worker   # running Worker; real Clerk token required for authenticated success
```

The workerd check uses synthetic RSA keys only inside an isolated test harness, not a
production authentication bypass. Live Clerk/Atlas/browser acceptance is separate and
not yet signed off. `@clerk/clerk-react` is used as requested, but npm now marks it
deprecated in favor of `@clerk/react`. See the migration report for dependency findings.

## Deployment

`npm run deploy -w worker` explicitly targets production. Configure production origins,
database and Clerk secrets separately; local `.dev.vars` does not provision them.
Cloudflare Pages builds `client/dist`, needs its public VITE variables at build time,
and uses `client/public/_redirects` for SPA routes.

The Phase 1–6 completion reports preserve historical implementation evidence; references
there to passwords, custom JWTs, endpoints or old setup are **not current instructions**.
No production deployment or live database/authentication verification is implied by a build.

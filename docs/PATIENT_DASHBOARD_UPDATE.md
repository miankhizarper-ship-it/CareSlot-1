# Patient dashboard and profile update

## Slot error diagnosis

The frontend uses the doctor **profile** ID from discovery and requests
`GET /api/doctors/:doctorId/slots?date=YYYY-MM-DD`, with the session bearer token.
The public slots handler queries the profile, active doctor account, weekday schedule,
and appointments. Schedules are persisted with MongoDB `_id`, `doctorId` and
`updatedAt` fields. Previously `generateSlots` passed the entire stored document
to the strict write schema (`daySchema`), which rejected those metadata fields.
This exception reached the generic 503 handler even for otherwise valid schedules.

Slot generation now explicitly extracts the five schedule fields before validating.
Write validation remains strict; invalid intervals/durations are not silently accepted.
The shared fix also covers date-filtered discovery and other callers of slot generation.
A regression test supplies metadata-bearing schedules and compares their slots to
plain schedule input. It also checks that malformed durations still fail and that
write schemas still reject extra fields.

Client default dates are now constructed from Asia/Karachi date parts rather than
relying on locale-specific `format()` ordering. Date query values are URL-encoded.
Existing stale-request protection, real API errors, no-schedule/not-approved messages,
and Refresh slots retry behavior are retained. No fallback/mock availability is used.

## Profile contract

- `GET /api/profile`: authenticated current user's safe account fields.
- `PUT /api/profile`: `{ name, phone, city }`, all required strings (phone/city may
  be empty); validates name length, phone characters and field lengths.
- Identity is selected by the authenticated user's database ID, never a body ID.
- Email, role and all unknown fields are rejected on update; secrets are not serialized.
- The UI route `/profile` supports patients, doctors and admins, with loading/retry,
  validation, busy, success and failure states. Auth context is updated after saving.
- City is an optional personal contact field, not a replacement for the doctor
  practice city. Professional doctor details remain in the doctor workspace.

## Verification and local acceptance

`npm run check` passed: 91 tests (1 setup, 82 Worker, 8 client), client build,
and development/production Worker dry runs. The pre-existing whatwg-url default
export warning remains during dry runs. No production deployment performed.

Browser and real MongoDB verification remain pending; automated tests include doubles,
not proof of live persistence. Locally with configured MongoDB:

1. Sign in as a patient. Confirm no signed-in banner, sidebar Profile navigation,
   bottom toggle and no moving/animated inner navigation items.
2. Visit Profile; test loading, invalid phone/name, save feedback and reload persistence.
   Verify email/role remain read-only and another account's data is never editable.
3. Select a verified active doctor with a saved enabled schedule. Open Choose your visit;
   inspect `/api/doctors/<profile-id>/slots?date=YYYY-MM-DD`, valid slots and Karachi dates.
4. Change dates, test no-schedule dates, Refresh slots and real offline/error feedback.
   Book and reschedule a slot, checking appointment listing and overlap prevention.
5. Verify details/reviews and booking remain dialogs with Escape/backdrop/close behavior,
   keyboard focus containment/restoration, body scroll lock and internal scrolling.
6. Check desktop and narrow mobile filters/cards/pagination, appointment empty-state
   Find a doctor CTA, populated cards and existing cancel/review workflows.

# Flight-change draft and idempotent delivery rollout

## Scope
This release adds a service-role-only `ft_change_drafts` store, immutable
`ft_change_dispatches` outbox entries, and append-only `ft_change_draft_events`.
It keeps existing fare calculations, change email template, signed consent,
airline reissue validation, and payment reconciliation unchanged.

## Root cause / existing incident
The legacy send handler masks all unexpected exceptions as
"Request unavailable or changed." An isolated transaction replayed an
existing voided authorization and reproduced PostgreSQL SQLSTATE 23505 from
the `ft_change_checkout` unique index. That index prevents reusing a
checkout URL, even if the prior authorization was voided. Do not drop it.
A second test with a different checkout URL is required to distinguish the
original user's unrecorded send payload from any other insert rejection.

## Deployment gates
1. Ensure the Vercel Git preview build for the exact commit is READY.
2. Create a dedicated staging Supabase branch with explicit cost approval,
   apply migration 172 there, and validate schema permissions.
3. Run backend test suite and frontend build against that staging database.
4. Complete authenticated manual CRM tests using a synthetic TICKETED fixture
   and a test-only recipient; do not send to real customers.
5. Exercise Resend in a configured test/sandbox environment. Verify actual
   provider IDs and delivery webhooks. A provider acceptance is not proof of
   inbox delivery.
6. Simulate timeout after provider acceptance, concurrent sends and browser
   reload. Confirm only one `ft_change_dispatches` and
   `ft_flight_changes` row per submission attempt.
7. Test payment link reuse. Verify an actionable error and unchanged saved
   draft; generate a new checkout link instead of disabling uniqueness.
8. Apply additive migration 172 to production *before* routing traffic to
   the new backend. Confirm read/write permissions and RLS.
9. Deploy staged production build with protected deployment; smoke test
   no-send save/resume using a synthetic fixture; promote only after checks.
10. Verify rollback candidate commit and monitor error rates.

## Database-only validation performed
All changes were rolled back; no fixture changes or email side effects:
- Schema functions, grants, and trigger definitions executed without error.
- First dispatch claim created exactly one authorization row and dispatch.
- Duplicate claim during sending did not claim another send.
- Explicit failure and retry reused the same dispatch ID and provider key.
- Sent finalization generated exactly one activity entry.
- CAS rejected an outdated draft version.
- Audit rows tracked draft creation and modification.

These do not replace authenticated browser or live-provider tests.

## Recovery and safety
- Do not retry an uncertain provider send after 23 hours. The Resend
  idempotency retention is 24 hours; reconcile via provider history.
- A failed dispatch reuses the *exact* stored payload and idempotency key.
- Do not reuse checkout links or payment order IDs between requests.
- An expired authorization link cannot be resent. It needs a newly
  reviewed authorization with a new token and, if appropriate, new payment link.
- The `TICKETED` test fixture is synthetic and must never be treated as a
  real issued ticket or reconciled against an airline.
- Customer authorization, payment capture, and airline ticket reissue remain
  independent verified milestones.

## Rollback
- Keep the prior production deployment ID and Git main commit.
- If the new UI/API fails, roll Vercel back to the previous READY production
  deployment. Do not automatically drop tables that might hold saved drafts
  or audit evidence.
- The schema addition is backward-compatible with the previous backend.
  Retain the new tables during an app rollback for investigation and export.
- Reconcile any 'sending' or 'uncertain' entries with Resend before future
  retries, using their immutable provider idempotency keys.
- Use a separately reviewed data-retention plan before dropping new tables.

## Outstanding release blockers
- Supabase dedicated staging branch requires cost approval.
- Authenticated UI tests, logout/login recovery, and actual provider delivery
  tests have not been run from this session.
- Expired failed authorizations require a separate explicit renewed-review
  workflow; sending an expired token is deliberately blocked.

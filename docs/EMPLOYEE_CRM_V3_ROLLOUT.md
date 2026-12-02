# Employee CRM V3 — pilot release boundary

This is the first isolated, non-production implementation slice. It is disabled by default. Do not merge or enable until a staging database is available and the owner confirms existing named staff/demo accounts have been inventoried. Existing legacy owner access is preserved. Ordinary staff tokens are allowed only in the isolated pilot endpoints, not historical admin/customer routes. The existing merchant-demo path is unchanged and must be audited before any general staff rollout.

## Included
- Reuse canonical flight/hotel/car assignee and team columns.
- Add immutable creator attribution columns and assignment version.
- Exact-reference restricted lookup with server-generated actor/time, persistent attempt limit, restricted response.
- Transactional owner-only reassignment with optimistic version check and append-only history.
- Internal documentation and activity panel, owner/agent work queues, field allowlist.
- Flight draft intake with a verified adult primary passenger, separate middle name, private ownership and creation event; no email or payment.
- Service-only invoker RPC, RLS and explicit privileges; no automatic grants to employees.

## Not yet released or complete
- Initial flight draft intake is implemented with transactional actor assignment and idempotency. Final booking creation, itinerary completion, hotel/car creation, and draft promotion still need integration.
- Per-operation locking and revocation across legacy edit/payment/authorization/export endpoints, linked records, tasks and independent tickets.
- Employee invitation/MFA/revocable sessions, manager delegation and employee-specific grant UI.
- Production-grade lookup attempt retention and abuse alerting; no attachments or mentions until secure object authorization.
- Notifications, reminders, approvals, commissions, routing, full metrics.
- Disposable PostgreSQL CI executes the new migration against a synthetic minimal schema and tests actual role scopes, owner transfer, stale writes, lookup limits, draft creation and privileges. Full Supabase migration-chain tests, concurrent transfer load tests and authenticated browser acceptance are still required.

## Deployment gate
1. Create an isolated Supabase staging project/branch and apply all prior migrations there.
2. Apply migration 142 in staging only. Verify privileges for anon/authenticated and service role.
3. Seed synthetic A/B/C, owner, manager and suspended employee; assign pilot permission only to synthetic accounts.
4. Execute integration tests including concurrent transfer and lookup rate limits. Verify no public or legacy employee token path can disclose data.
5. Complete booking creation, linked-record policy enforcement and real end-to-end tests before production staff onboarding.
6. Follow feature → develop → staging → main. Keep EMPLOYEE_WORKSPACE_ENABLED unset in production until sign-off.

## Pilot employee management
Owner-only editing of isolated sales/support/manager role templates and suspension/reactivation now included. Effective permissions re-read from database and session versions invalidate previous tokens. The owner can use the existing staff directory for named accounts. Invitation flow, MFA, individual exceptions and full staff lifecycle remain outstanding. No real accounts created.

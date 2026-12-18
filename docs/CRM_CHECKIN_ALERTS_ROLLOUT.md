# CRM Check-In Alerts: Rollout and Operations

This feature only creates internal CRM check-in alerts. It does not contact passengers or perform airline check-in.

## Components

- Backend normalizer: backend/src/modules/backoffice/checkin-alerts.normalizer.mjs
- Durable reconciliation worker: backend/src/modules/backoffice/checkin-alerts.worker.mjs
- Secured API and one-use cron endpoint: backend/src/modules/backoffice/checkin-alerts.routes.mjs
- Private tables, triggers and disabled cron: backend/migrations/167_crm_checkin_notifications.sql
- Bell and notification management: frontend/src/features/backoffice/CheckinNotificationBell.js

## Safety and invariants

- Do not enable the cron job until the matching application and database migration have been verified together.
- Interpret every segment's departure with the IANA time zone of its origin airport.
- Canonical itinerary rows supersede the legacy flights table. Unknown time zones and ambiguous DST transitions remain under review.
- Only active TICKETED and nondeleted bookings produce alerts. Airline-specific windows are configurable; 24 hours is the default.
- The unique booking+segment slot prevents duplicate schedules. Unique schedule_id prevents duplicate notifications. Read/dismiss state is stored independently by staff member.
- The notification API enforces the current booking ownership/team scope, not a stale snapshot.
- Large itinerary rewrites/reordering require validation of logical segment identity.

## Release procedure

1. Run the CRM check-in alert and travel reminder tests in GitHub Actions.
2. Verify a Vercel preview build and inspect the bell on desktop/mobile, light/dark themes.
3. Validate migration 167 in an isolated Supabase environment and confirm all new tables have RLS enabled and public/anon/authenticated grants revoked.
4. Run synthetic multi-segment fixtures: JFK, LAX, PHX, DST spring-forward and fall-back, and missing airport codes.
5. Test a TICKETED booking created inside the check-in window, cancellation, reassignment, departure changes, duplicate cron runs, and sign-out/sign-in read persistence.
6. Deploy backend/frontend and apply the migration; leave the cron job inactive.
7. Backfill the existing dirty-booking queue through a controlled worker tick, verify notifications, scopes, and error metrics.
8. Enable the minute cron only after the dry run and security review.

Activation SQL (after review):

    select cron.alter_job(
      job_id := (select jobid from cron.job where jobname='crm-checkin-alerts-minute'),
      active := true
    );

## Operations

Read-only health checks:

    select jobname,schedule,active from cron.job where jobname='crm-checkin-alerts-minute';
    select status,count(*) from public.crm_checkin_schedules group by status;
    select count(*) as queued_bookings from public.crm_checkin_dirty_bookings;
    select status,count(*) from public.crm_checkin_worker_runs
      where scheduled_at > now()-interval '1 day' group by status;

Emergency kill switch:

    select cron.alter_job(
      job_id := (select jobid from cron.job where jobname='crm-checkin-alerts-minute'),
      active := false
    );

The old CRM build does not depend on these additive tables, so roll back the application first if required. Do not delete tables while investigating notification history.

## Expected behavior and limitations

Alerts are usually persisted within a minute of eligibility and shown in an open CRM within the next 30-second poll. Actual airline check-in availability is not verified externally; the feature uses the scheduled flight time stored in the CRM, with a 24-hour default or a verified airline override. Unknown or ambiguous local times must be fixed by an operator before alerts are generated.

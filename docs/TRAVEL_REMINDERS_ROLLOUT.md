# Travel reminders rollout

## Initial release
- Flight bookings and independently sent verified e-ticket snapshots are normalized into a journey.
- Four milestone schedules, with departure-local dates for 7/5/3-day reminders and exact 24-hour timing.
- Booking dropdowns, upcoming travel filters, owner-only reminder dashboard, HTML previews, exclusion/restore, cancellation/opt-out, manual resend workflow and archived delivery activity.
- Linked tickets reuse their booking's schedule. Potential unlinked duplicates are held for human review, not merged automatically.
- Manual sending is restricted to the verified primary recipient. Alternate-recipient verification is not implemented.
- Provider acceptance is not proof of delivery or open. Delivery/open updates depend on the existing verified Resend webhook being configured for the reminder sender.
- Definite provider rejection can be intentionally resent by an owner. Unknown outcomes are held; no blind retry. Automated rate-limit backoff and an explicit reconciliation UI are follow-up work.

## Deployment gates
1. Apply migrations 147 through 150 in order; settings default to disabled and dry-run.
2. Deploy this commit and verify authenticated routes, existing booking/ticket screens and email previews.
3. Keep TRAVEL_REMINDER_SEND_ENABLED unset until initial schedules and an internal test email are approved.
4. The 15-minute cron is initially inactive. After production route verification, activate only the dedicated travel-reminders-quarter-hour job. It uses a one-time expiring tick token, not a persistent credential.
5. Verify worker-run status, eligible schedule counts and no sends in dry run. Only after review configure TRAVEL_REMINDER_SEND_ENABLED and explicitly turn off dry-run and enable automatic reminders.
6. To stop delivery immediately, set travel_reminder_settings.enabled=false and dry_run=true, remove the deployment send switch, and deactivate the named cron job if needed.

No original booking, payment, e-ticket, or passenger data is modified. New tables use service-role access only. Review the full acceptance matrix before enabling customer delivery.

# Booking email open tracking (develop)

This feature adds per-send open detection to Admin > Booking Management > **8. Email & Authorization Actions** for Booking Confirmation, Authorization, and Final Ticket.

## Deployment prerequisites
1. Apply `backend/migrations/166_booking_email_open_tracking.sql` to the matching Supabase database **before deploying this change**. The tables and tracking RPCs are service-role-only; the public tracking pixel returns a non-identifying 1×1 GIF.
2. Verify the site's `/api/booking-email-open/<opaque-uuid>.gif` GET endpoint reaches the backend. The tracking image is added only to newly sent HTML booking emails, never to existing messages, PDFs, or previews.
3. Configure the existing optional verified Resend webhook endpoint (`/api/webhooks/resend` or `/api/webhooks/resend-independent-tickets`) with `RESEND_INDEPENDENT_TICKET_WEBHOOK_SECRET` if provider events (delivered/opened/failed) are also desired. Tracking pixels can work independently.
4. To test, send **one authorized test email to an address you control** (do not use a real customer address). Open the HTML email with image loading enabled; the admin card should report "Open detected". Verify the status resets to "No open detected yet" after an intentional resend, and that the older attempt is not confused with the latest one.

## UI behavior
- Every booking email type shows the *latest tracked send attempt*. A resend creates a new token, so previous opens cannot masquerade as opens of the resend.
- After a send: `No open detected yet · images may be blocked`.
- After an image request or verified Resend open event: `Open detected`, with first detection timestamp and detection count.
- Existing historical emails, manually sent emails, or messages sent before the migration show `Open tracking unavailable for this email` instead of a misleading "Not opened".
- The page checks every 15 seconds while visible. A new open detection triggers an in-page notification. **Enable Desktop Alerts** asks for browser notification permission and can notify while the tab remains open; it is **not** a server-side push notification and cannot alert if the app is closed.
- The Final Ticket card also reads existing `independent_ticket_activity` data when the separate E-Ticket Generator is enabled, avoiding duplicate tracking for that workflow.

## Privacy and limitations
- A visible notice is appended to every newly tracked message. No IP addresses, user agents, geolocation or device identifiers are stored by this feature.
- Email proxies, antivirus scanners, and image preloading can trigger the pixel; image blocking can suppress it. **Detection is not proof that the recipient personally opened or read the email.** No detection is not proof of non-reading.
- Track only business-related emails in compliance with applicable notices and privacy requirements.
- The tracking UI requires a service-role-backed authenticated admin API; tokens are never included in API responses.

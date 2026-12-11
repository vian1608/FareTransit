-- Active reminder workspace is restricted to current CRM flight bookings.
-- Retain historical journeys and email attempts for audit; do not delete data.
begin;
create view public.ft_current_booking_reminder_journeys with (security_invoker=true) as
select j.*
from public.travel_journeys j
join public.bookings b on j.source_type='booking' and j.source_id=b.id
where b.deleted_at is null
  and upper(trim(coalesce(b.status::text,''))) not in ('CANCELLED','CANCELED','REFUNDED','VOID','VOIDED')
  and j.status <> 'cancelled';
create view public.ft_current_booking_reminder_attempts with (security_invoker=true) as
select a.* from public.travel_reminder_attempts a
join public.ft_current_booking_reminder_journeys j on j.id=a.journey_id;
create view public.ft_current_booking_reminder_schedule with (security_invoker=true) as
select r.* from public.travel_reminders r
join public.ft_current_booking_reminder_journeys j on j.id=r.journey_id;
revoke all on public.ft_current_booking_reminder_journeys,public.ft_current_booking_reminder_attempts,public.ft_current_booking_reminder_schedule from public,anon,authenticated;
grant select on public.ft_current_booking_reminder_journeys,public.ft_current_booking_reminder_attempts,public.ft_current_booking_reminder_schedule to service_role;
-- Standalone tickets no longer participate in automatic CRM reminder delivery.
update public.travel_reminder_settings set allow_direct=false,updated_at=now() where id=true and allow_direct=true;
commit;

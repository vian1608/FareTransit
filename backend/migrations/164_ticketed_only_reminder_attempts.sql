-- Preserve the current claim/sequence guards from migration 159.
-- Reject new delivery attempts for stale, deleted or non-ticketed CRM sources.
begin;
create or replace function public.ft_require_ticketed_reminder_attempt()
returns trigger language plpgsql security invoker set search_path='' as $fn$
begin
  if new.status in ('queued','processing') and not exists(
    select 1 from public.travel_journeys j
    join public.bookings b on j.source_type='booking' and j.source_id=b.id
    where j.id=new.journey_id and j.status='active'
      and not j.excluded and not j.opted_out and not j.cancelled_by_admin
      and b.deleted_at is null and upper(trim(b.status::text))='TICKETED'
      and upper(trim(j.source_status))='TICKETED'
      and lower(trim(b.email))=lower(trim(new.recipient_email))
      and lower(trim(j.customer_email))=lower(trim(new.recipient_email))
      and j.departure_at>now()
      and (new.trigger_type<>'automatic' or j.departure_at>now()+interval '2 hours')
      and exists(select 1 from public.travel_reminder_settings s
        where s.id=true and not s.dry_run and s.allow_booking
          and (new.trigger_type<>'automatic' or s.enabled))
  ) then
    raise exception 'Travel reminders require a current eligible TICKETED CRM booking' using errcode='23514';
  end if;
  return new;
end $fn$;
revoke all on function public.ft_require_ticketed_reminder_attempt() from public,anon,authenticated;
grant execute on function public.ft_require_ticketed_reminder_attempt() to service_role;
drop trigger if exists ft_ticketed_only_reminder_attempt on public.travel_reminder_attempts;
create trigger ft_ticketed_only_reminder_attempt before insert on public.travel_reminder_attempts
for each row execute function public.ft_require_ticketed_reminder_attempt();
commit;

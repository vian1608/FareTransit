-- Enforce the current CRM TICKETED status at claim and attempt creation.
begin;
create or replace function public.ft_claim_travel_reminder() returns setof public.travel_reminders
language sql security invoker set search_path=public as $function$
 with candidate as (
 select r.id from public.travel_reminders r join public.travel_journeys j on j.id=r.journey_id
 cross join public.travel_reminder_settings s
 where s.enabled and not s.dry_run and not j.excluded and j.status='active'
 and j.source_type='booking' and s.allow_booking
 and exists(select 1 from public.bookings b where b.id=j.source_id and b.deleted_at is null and upper(trim(b.status::text))='TICKETED')
 and r.milestone=any(s.stages) and r.status in ('scheduled','queued') and r.scheduled_at<=now()
 and coalesce(r.next_attempt_at,r.scheduled_at)<=now()
 and j.departure_at>now()+interval '2 hours'
 and not exists(select 1 from public.travel_reminders x where x.journey_id=j.id and x.status in ('processing','uncertain'))
 and not exists(select 1 from public.travel_reminder_attempts a where a.journey_id=j.id and a.status in ('processing','uncertain'))
 and not exists(select 1 from public.travel_reminder_attempts a where a.journey_id=j.id and a.status='accepted' and a.accepted_at>now()-interval '24 hours')
 and (j.last_communication_at is null or j.last_communication_at<=now()-interval '6 hours')
 order by r.scheduled_at desc,r.id limit 1 for update of j,r skip locked
 ) update public.travel_reminders r set status='processing',lease_until=now()+interval '5 minutes',updated_at=now()
 from candidate c where r.id=c.id returning r.*;
$function$;
revoke execute on function public.ft_claim_travel_reminder() from public,anon,authenticated;
grant execute on function public.ft_claim_travel_reminder() to service_role;

create function public.ft_require_ticketed_reminder_attempt() returns trigger
language plpgsql security invoker set search_path='' as $function$
begin
 if not exists(select 1 from public.travel_journeys j join public.bookings b on j.source_type='booking' and j.source_id=b.id
 where j.id=new.journey_id and b.deleted_at is null and upper(trim(b.status::text))='TICKETED') then
  raise exception 'Travel reminders require a current TICKETED CRM booking' using errcode='23514';
 end if;
 return new;
end
$function$;
revoke execute on function public.ft_require_ticketed_reminder_attempt() from public,anon,authenticated;
grant execute on function public.ft_require_ticketed_reminder_attempt() to service_role;
create trigger ft_ticketed_only_reminder_attempt before insert on public.travel_reminder_attempts
for each row execute function public.ft_require_ticketed_reminder_attempt();
commit;

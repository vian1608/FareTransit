begin;
-- Keep old and new application versions safe; never re-arm a superseded stage.
create or replace function public.ft_guard_travel_reminder_sequence()
returns trigger language plpgsql security invoker set search_path='' as $fn$
begin
 if new.status in ('scheduled','queued','processing') and (
 exists(select 1 from public.travel_reminders r where r.journey_id=new.journey_id and r.id<>new.id and r.status in ('accepted','processing','uncertain') and array_position(array['7d','5d','3d','24h'],r.milestone)>=array_position(array['7d','5d','3d','24h'],new.milestone))
 or exists(select 1 from public.travel_reminder_attempts a join public.travel_reminders r on r.id=a.reminder_id where a.journey_id=new.journey_id and a.status in ('accepted','processing','uncertain') and array_position(array['7d','5d','3d','24h'],r.milestone)>=array_position(array['7d','5d','3d','24h'],new.milestone))) then
  new.status:='skipped';new.skip_reason:='Earlier or repeated milestone superseded by delivery history';new.lease_until:=null;
 end if;
 return new;
end $fn$;
revoke all on function public.ft_guard_travel_reminder_sequence() from public,anon,authenticated;
grant execute on function public.ft_guard_travel_reminder_sequence() to service_role;
create trigger ft_travel_reminder_sequence_guard before insert or update on public.travel_reminders for each row execute function public.ft_guard_travel_reminder_sequence();
update public.travel_reminders r set status=r.status where r.status in ('scheduled','queued') and exists(select 1 from public.travel_reminders prior where prior.journey_id=r.journey_id and prior.id<>r.id and prior.status in ('accepted','processing','uncertain') and array_position(array['7d','5d','3d','24h'],prior.milestone)>=array_position(array['7d','5d','3d','24h'],r.milestone));
CREATE OR REPLACE FUNCTION public.ft_claim_travel_reminder()
 RETURNS SETOF travel_reminders
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
 with candidate as (
 select r.id from public.travel_reminders r join public.travel_journeys j on j.id=r.journey_id
 cross join public.travel_reminder_settings s
 where s.enabled and not s.dry_run and not j.excluded and j.status='active'
 and j.source_type='booking' and s.allow_booking and not j.opted_out and not j.cancelled_by_admin
 and r.departure_identity=coalesce(to_char(j.departure_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),j.departure_date,'unknown')
 and not exists(select 1 from public.travel_reminders prior where prior.journey_id=r.journey_id and prior.status in ('accepted','processing','uncertain') and array_position(array['7d','5d','3d','24h'],prior.milestone)>=array_position(array['7d','5d','3d','24h'],r.milestone) and prior.id<>r.id)
 and not exists(select 1 from public.travel_reminder_attempts a join public.travel_reminders prior on prior.id=a.reminder_id where a.journey_id=r.journey_id and a.status in ('accepted','processing','uncertain') and array_position(array['7d','5d','3d','24h'],prior.milestone)>=array_position(array['7d','5d','3d','24h'],r.milestone))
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
$function$
;
revoke all on function public.ft_claim_travel_reminder() from public,anon,authenticated;
grant execute on function public.ft_claim_travel_reminder() to service_role;
commit;

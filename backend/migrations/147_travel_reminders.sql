-- Travel reminder foundation: private service-role data, no sending enabled.
begin;
create table public.travel_reminder_settings (
 id boolean primary key default true check(id), enabled boolean not null default false,
 dry_run boolean not null default true, updated_at timestamptz not null default now(),
 stages text[] not null default array['7d','5d','3d','24h'], local_send_time time not null default '09:00',
 allow_booking boolean not null default true, allow_direct boolean not null default true,
 allow_late boolean not null default true
);
insert into public.travel_reminder_settings(id) values(true);
create table public.travel_journeys (
 id uuid primary key default gen_random_uuid(), source_type text not null check(source_type in ('booking','direct')),
 source_id uuid not null, reference text not null, customer_name text, customer_email text, customer_phone text,
 route text, departure_date text, departure_at timestamptz, departure_timezone text, departure_time text,
 return_date text, passenger_count integer, airline text, pnr text, identity_key text,
 eligible_at timestamptz, last_communication_at timestamptz, source_revision text,
 source_status text not null, status text not null check(status in ('active','pending','cancelled','completed','needs_review')),
 issue text, excluded boolean not null default false, exclusion_reason text, excluded_by text, excluded_at timestamptz,
 updated_at timestamptz not null default now(), unique(source_type,source_id)
);
create index travel_journeys_identity_idx on public.travel_journeys(identity_key);
create table public.travel_journey_sources (
 source_type text not null check(source_type in ('booking','direct')),source_id uuid not null,
 journey_id uuid not null references public.travel_journeys(id),source_revision text, updated_at timestamptz not null default now(),
 primary key(source_type,source_id)
);
create table public.travel_reminders (
 id uuid primary key default gen_random_uuid(), journey_id uuid not null references public.travel_journeys(id),
 departure_identity text not null, milestone text not null check(milestone in ('7d','5d','3d','24h')),
 scheduled_at timestamptz, status text not null check(status in ('scheduled','queued','processing','accepted','skipped','failed','uncertain','excluded')),
 skip_reason text, accepted_at timestamptz, lease_until timestamptz, next_attempt_at timestamptz,
 updated_at timestamptz not null default now(), unique(journey_id,departure_identity,milestone)
);
create index travel_reminders_due_idx on public.travel_reminders(scheduled_at) where status in ('scheduled','queued');
create table public.travel_reminder_attempts (
 id uuid primary key default gen_random_uuid(), journey_id uuid not null references public.travel_journeys(id),
 reminder_id uuid references public.travel_reminders(id), request_id text not null unique,
 trigger_type text not null check(trigger_type in ('automatic','manual')), recipient_email text not null,
 subject text not null, html text not null, plain_text text not null, status text not null check(status in ('queued','processing','accepted','failed','uncertain')),
 provider_message_id text unique, requested_by text, resend_of_id uuid references public.travel_reminder_attempts(id),
 reason text, last_error text, created_at timestamptz not null default now(), accepted_at timestamptz
);
create index travel_attempts_journey_idx on public.travel_reminder_attempts(journey_id,created_at desc);
-- Minimal projection: never copy payment/card/passport data into reminder storage.
create view public.ft_travel_booking_sources with (security_invoker=true) as
select b.id,b.confirmation_code as reference,b.status,b.deleted_at,b.passenger_name as customer_name,b.email as customer_email,b.phone as customer_phone,
 b.created_at,b.updated_at,b.ticketed_at,b.ticket_issued_at,
 greatest(b.final_confirmation_email_sent_at,b.email_sent_at) as last_communication_at,
 coalesce(nullif(b.airline_confirmation_number,''),nullif(b.airline_confirmation_code,''),nullif(b.supplier_confirmation_code,''),nullif(b.supplier_confirmation,'')) as pnr,
 b.airline_name,
 coalesce((select count(*)::int from public.travellers p where p.booking_id=b.id),0) as passenger_count,
 coalesce(
 (select jsonb_agg(jsonb_build_object('direction',case when lower(coalesce(s.journey_direction,s.direction,'')) in ('return','inbound') then 'inbound' else 'outbound' end,'from',s.origin_airport,'to',s.destination_airport,'departureDate',s.departure_date,'departureTime',s.departure_time,'carrier',coalesce(s.carrier_code,s.marketing_carrier_code),'flight',s.flight_number) order by coalesce(s.segment_sequence,s.segment_order,9999),s.id) from public.booking_itinerary_segments s where s.booking_id=b.id),
 (select jsonb_agg(jsonb_build_object('direction',case when lower(coalesce(f.leg,'')) in ('return','inbound') then 'inbound' else 'outbound' end,'from',f.departure_airport,'to',f.arrival_airport,'departureDate',f.departure_date,'departureTime',f.departure_time_str,'carrier',f.carrier_code,'flight',f.flight_number) order by case when lower(coalesce(f.leg,'')) in ('return','inbound') then 1 else 0 end,f.departure_date,f.departure_time_str,f.id) from public.flights f where f.booking_id=b.id),'[]'::jsonb) as segments
from public.bookings b;
create view public.ft_travel_direct_sources with (security_invoker=true) as
select t.id,t.reference,t.source_booking_id,t.revision as current_revision,t.updated_at,
 d.revision,d.id as delivery_id,a.sent_at,d.payload#>>'{snapshot,customer,name}' as customer_name,
 d.payload#>>'{snapshot,customer,email}' as customer_email,d.payload#>>'{snapshot,customer,phone}' as customer_phone,
 d.payload#>'{snapshot,segments}' as segments,d.payload#>'{snapshot,references}' as refs,
 jsonb_array_length(coalesce(d.payload#>'{snapshot,passengers}','[]'::jsonb)) as passenger_count,
 a.provider_status
from public.independent_tickets t
join lateral (select d.* from public.independent_ticket_deliveries d join public.independent_ticket_activity a on a.id=d.id
 where d.ticket_id=t.id and d.status='sent' and d.provider_id is not null and d.payload#>>'{snapshot,verified}'='true'
 and lower(trim(d.payload->>'recipient'))=lower(trim(d.payload#>>'{snapshot,customer,email}'))
 order by d.revision desc,a.sent_at desc nulls last,d.created_at desc limit 1) d on true
join public.independent_ticket_activity a on a.id=d.id;
-- No anon/authenticated access; all reads and writes via owner-authorized backend.
do $$ declare t text; begin
 foreach t in array array['travel_reminder_settings','travel_journeys','travel_journey_sources','travel_reminders','travel_reminder_attempts'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
end $$;
revoke all on public.ft_travel_booking_sources,public.ft_travel_direct_sources from public,anon,authenticated;
grant select on public.ft_travel_booking_sources,public.ft_travel_direct_sources to service_role;
-- Atomic claim, immutable accepted/uncertain events. Dry run never claims.
create function public.ft_claim_travel_reminder() returns setof public.travel_reminders
language sql security invoker set search_path=public as $$
 with candidate as (
 select r.id from public.travel_reminders r join public.travel_journeys j on j.id=r.journey_id
 cross join public.travel_reminder_settings s
 where s.enabled and not s.dry_run and not j.excluded and j.status='active'
 and (case when j.source_type='booking' then s.allow_booking else s.allow_direct end)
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
$$;
revoke execute on function public.ft_claim_travel_reminder() from public,anon,authenticated;
grant execute on function public.ft_claim_travel_reminder() to service_role;
commit;

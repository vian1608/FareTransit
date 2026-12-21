begin;
set local lock_timeout='3s';
alter table public.travel_journeys drop constraint travel_journeys_status_check,
 add constraint travel_journeys_status_check check(status in ('active','pending','cancelled','completed','needs_review','in_progress'));
create or replace view public.ft_travel_booking_sources with (security_invoker=true) as
select b.id,b.confirmation_code as reference,b.status,b.deleted_at,b.passenger_name as customer_name,b.email as customer_email,b.phone as customer_phone,
 b.created_at,b.updated_at,b.ticketed_at,b.ticket_issued_at,
 greatest(b.final_confirmation_email_sent_at,b.email_sent_at) as last_communication_at,
 coalesce(nullif(b.airline_confirmation_number,''),nullif(b.airline_confirmation_code,''),nullif(b.supplier_confirmation_code,''),nullif(b.supplier_confirmation,'')) as pnr,
 b.airline_name,
 coalesce((select count(*)::int from public.travellers p where p.booking_id=b.id),0) as passenger_count,
 coalesce(
 (select jsonb_agg(jsonb_build_object('direction',case when lower(coalesce(s.journey_direction,s.direction,'')) in ('return','inbound') then 'inbound' else 'outbound' end,'from',s.origin_airport,'to',s.destination_airport,'departureDate',s.departure_date,'departureTime',s.departure_time,'arrivalDate',s.arrival_date,'arrivalTime',s.arrival_time,'nextDay',s.arrival_next_day,'carrier',coalesce(s.carrier_code,s.marketing_carrier_code),'flight',s.flight_number) order by s.journey_index,coalesce(s.segment_sequence,s.segment_order,9999),s.id) from public.booking_itinerary_segments s where s.booking_id=b.id),
 (select jsonb_agg(jsonb_build_object('direction',case when lower(coalesce(f.leg,'')) in ('return','inbound') then 'inbound' else 'outbound' end,'from',f.departure_airport,'to',f.arrival_airport,'departureDate',f.departure_date,'departureTime',f.departure_time_str,'arrivalDate',f.arrival_date,'arrivalTime',f.arrival_time_str,'carrier',f.carrier_code,'flight',f.flight_number) order by case when lower(coalesce(f.leg,'')) in ('return','inbound') then 1 else 0 end,f.departure_date,f.departure_time_str,f.id) from public.flights f where f.booking_id=b.id),'[]'::jsonb) as segments,b.payment_status,b.ticket_status,b.itinerary_type
from public.bookings b;

-- No email bodies, credentials or standalone tickets in the dashboard projection.
create view public.ft_reminder_dashboard with (security_invoker=true) as
select j.*,s.segments,s.status as live_status,s.payment_status,s.ticket_status,s.itinerary_type,
 s.customer_email as live_email,
 exists(select from public.booking_airline_reservations br where br.booking_id=j.source_id) multi_reservation,
 coalesce((select jsonb_agg(jsonb_build_object('milestone',r.milestone,'departure_identity',r.departure_identity,
   'scheduled_at',r.scheduled_at,'status',r.status,'skip_reason',r.skip_reason))
   from public.travel_reminders r where r.journey_id=j.id and r.departure_identity=
   coalesce(to_char(j.departure_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),j.departure_date,'unknown')),'[]'::jsonb) reminders,
 a.accepted,a.delivered,a.unconfirmed,a.issues
from public.ft_current_booking_reminder_journeys j join public.ft_travel_booking_sources s on s.id=j.source_id
cross join lateral (
 select count(*) filter(where status='accepted') accepted,count(*) filter(where delivered_at is not null) delivered,
 count(*) filter(where status='accepted' and delivery_status is null and delivered_at is null) unconfirmed,
 count(*) filter(where status in ('failed','uncertain') or delivery_status in ('bounced','complained','suppressed','failed')) issues
 from public.travel_reminder_attempts where journey_id=j.id
) a;
revoke all on public.ft_reminder_dashboard from public,anon,authenticated;
grant select on public.ft_reminder_dashboard to service_role;

-- These routines are service-role only; the browser never receives a Supabase secret.
create or replace function public.ft_crm_checkin_feed(
 p_user_key text,p_scope text,p_staff_id uuid,p_team_id uuid,
 p_limit integer default 25,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path=public as $$
 with visible as (
  select n.id,n.updated_at as generation,u.updated_at as state_version,n.opened_at,s.booking_id,s.passenger_name,s.booking_reference,s.pnr,
   s.airline_name,s.airline_code,s.origin_airport,s.destination_airport,s.flight_number,
   s.departure_local_date,s.departure_local_time,s.departure_timezone,
   s.departure_at,s.checkin_opens_at,s.checkin_window_hours,
   u.read_at,u.dismissed_at
  from public.crm_checkin_notifications n
  join public.crm_checkin_schedules s on s.id=n.schedule_id
  join public.bookings b on b.id=s.booking_id
  left join public.crm_checkin_notification_user_state u
   on u.notification_id=n.id and u.user_key=p_user_key
  where n.status='active' and s.status='scheduled'
   and b.status='TICKETED' and b.deleted_at is null
   and u.dismissed_at is null
   and ((p_scope='ALL') or
        (p_scope='TEAM' and p_team_id is not null and b.team_id=p_team_id) or
        (p_scope='OWN' and p_staff_id is not null and b.assigned_agent_id=p_staff_id))
 )
 select jsonb_build_object(
  'snapshot',coalesce((select jsonb_agg(jsonb_build_object('id',id,'generation',generation,'state_version',state_version)) from visible where read_at is null),'[]'::jsonb),
  'unreadCount',(select count(*) from visible where read_at is null),
  'totalCount',(select count(*) from visible),
  'items',coalesce((select jsonb_agg(to_jsonb(x) order by x.opened_at desc,x.id desc)
   from (select * from visible order by opened_at desc,id desc
         limit least(greatest(p_limit,1),100) offset greatest(p_offset,0)) x),'[]'::jsonb)
 );
$$;

-- Only acknowledge the exact unread generations returned to this account.
create function public.ft_crm_checkin_ack(p_user_key text,p_scope text,p_staff_id uuid,p_team_id uuid,p_snapshot jsonb)
returns integer language sql security invoker set search_path='' as $$
 with requested as (
  select distinct * from jsonb_to_recordset(p_snapshot) as x(id uuid,generation timestamptz,state_version timestamptz)
 ), visible as (
  select n.id,x.state_version
  from requested x join public.crm_checkin_notifications n on n.id=x.id and n.updated_at=x.generation
  join public.crm_checkin_schedules s on s.id=n.schedule_id
  join public.bookings b on b.id=s.booking_id
  left join public.crm_checkin_notification_user_state u on u.notification_id=n.id and u.user_key=p_user_key
  where n.status='active' and s.status='scheduled' and b.status='TICKETED' and b.deleted_at is null
    and u.dismissed_at is null and u.read_at is null and u.updated_at is not distinct from x.state_version
    and (p_scope='ALL' or (p_scope='TEAM' and b.team_id=p_team_id) or (p_scope='OWN' and b.assigned_agent_id=p_staff_id))
  order by n.id for update of n
 ), changed as (
  insert into public.crm_checkin_notification_user_state as u(notification_id,user_key,read_at)
  select id,p_user_key,now() from visible
  on conflict(notification_id,user_key) do update set read_at=now(),updated_at=now()
   where u.read_at is null and u.dismissed_at is null and exists(
    select from visible v where v.id=u.notification_id and v.state_version=u.updated_at)
  returning notification_id
 ) select count(*)::integer from changed;
$$;
revoke all on function public.ft_crm_checkin_ack(text,text,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ft_crm_checkin_ack(text,text,uuid,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
commit;

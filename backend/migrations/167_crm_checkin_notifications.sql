-- CRM check-in alert foundation. Safe to apply before enabling the scheduler.
-- Flight date/time normalization is performed by the existing trusted Node airport-timezone utility.
begin;

create table public.crm_checkin_dirty_bookings (
 booking_id uuid primary key references public.bookings(id) on delete cascade,
 touched_at timestamptz not null default clock_timestamp()
);
create index crm_checkin_dirty_touched_idx on public.crm_checkin_dirty_bookings(touched_at);

create table public.crm_checkin_schedules (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references public.bookings(id) on delete cascade,
 segment_slot text not null check(length(segment_slot) between 1 and 150),
 source_segment_id uuid,
 source_kind text not null check(source_kind in ('canonical','legacy','unresolved')),
 passenger_name text,
 booking_reference text,
 airline_name text,
 airline_code text,
 pnr text,
 origin_airport text,
 destination_airport text,
 flight_number text,
 departure_local_date text,
 departure_local_time text,
 departure_timezone text,
 departure_at timestamptz,
 checkin_opens_at timestamptz,
 checkin_window_hours integer not null default 24 check(checkin_window_hours between 1 and 72),
 assigned_agent_id uuid,
 team_id uuid,
 status text not null default 'review' check(status in ('scheduled','review','cancelled','expired')),
 review_reason text,
 fingerprint text not null,
 updated_at timestamptz not null default now(),
 unique(booking_id,segment_slot)
);
create index crm_checkin_due_idx on public.crm_checkin_schedules(checkin_opens_at)
 where status='scheduled';
create index crm_checkin_booking_idx on public.crm_checkin_schedules(booking_id);

create table public.crm_checkin_notifications (
 id uuid primary key default gen_random_uuid(),
 schedule_id uuid not null unique references public.crm_checkin_schedules(id) on delete cascade,
 status text not null default 'active' check(status in ('active','superseded')),
 opened_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index crm_checkin_notif_recent_idx on public.crm_checkin_notifications(opened_at desc)
 where status='active';

create table public.crm_checkin_notification_user_state (
 notification_id uuid not null references public.crm_checkin_notifications(id) on delete cascade,
 user_key text not null check(length(user_key) between 5 and 300),
 read_at timestamptz,
 dismissed_at timestamptz,
 updated_at timestamptz not null default now(),
 primary key(notification_id,user_key)
);
create index crm_checkin_user_state_idx on public.crm_checkin_notification_user_state(user_key);

create table public.crm_checkin_airline_policies(
 airline_code text primary key check(airline_code ~ '^[A-Z0-9]{2,3}
 id uuid primary key default gen_random_uuid(),
 token_hash text not null unique,
 scheduled_at timestamptz not null default now(),
 expires_at timestamptz not null,
 claimed_at timestamptz,
 completed_at timestamptz,
 status text not null default 'queued' check(status in ('queued','running','completed','failed')),
 summary jsonb
);

do $$ declare t text; begin
 foreach t in array array[
  'crm_checkin_dirty_bookings','crm_checkin_schedules','crm_checkin_notifications',
  'crm_checkin_notification_user_state','crm_checkin_worker_runs',
  'crm_checkin_airline_policies'
 ] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
end $$;

-- Any creation, cancellation, itinerary edit or reservation edit schedules a reconciliation.
create function public.ft_mark_crm_checkin_dirty() returns trigger
language plpgsql security invoker set search_path=public as $$
declare bid uuid;
begin
 if tg_op='UPDATE' then
  if to_jsonb(new)=to_jsonb(old) then return new; end if;
 end if;
 if tg_table_name='bookings' then
  bid:=case when tg_op='DELETE' then old.id else new.id end;
 else
  bid:=case when tg_op='DELETE' then old.booking_id else new.booking_id end;
 end if;
 if tg_op='DELETE' and tg_table_name='bookings' then return old; end if;
 insert into public.crm_checkin_dirty_bookings(booking_id,touched_at)
 values(bid,clock_timestamp())
 on conflict(booking_id) do update set touched_at=excluded.touched_at;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger ft_checkin_booking_dirty after insert or update of
 status,deleted_at,passenger_name,confirmation_code,airline_name,airline_code,
 airline_confirmation_number,airline_confirmation_code,assigned_agent_id,team_id
 on public.bookings for each row execute function public.ft_mark_crm_checkin_dirty();
create trigger ft_checkin_flight_dirty after insert or update or delete on public.flights
 for each row execute function public.ft_mark_crm_checkin_dirty();
create trigger ft_checkin_segment_dirty after insert or update or delete on public.booking_itinerary_segments
 for each row execute function public.ft_mark_crm_checkin_dirty();
create trigger ft_checkin_reservation_dirty after insert or update or delete on public.booking_airline_reservations
 for each row execute function public.ft_mark_crm_checkin_dirty();
create trigger ft_checkin_reservation_link_dirty after insert or update or delete on public.reservation_segments
 for each row execute function public.ft_mark_crm_checkin_dirty();

create function public.ft_ack_crm_checkin_dirty(p_booking_id uuid,p_touched_at timestamptz)
returns integer language plpgsql security invoker set search_path=public as $$
declare deleted_rows integer;
begin
 delete from public.crm_checkin_dirty_bookings
 where booking_id=p_booking_id and touched_at=p_touched_at;
 get diagnostics deleted_rows=row_count;
 return deleted_rows;
end $$;

-- A single transaction replaces the booking's active schedule projection.
-- "segment_slot" is a stable journey/leg slot, not a timestamp or row revision.
create function public.ft_reconcile_crm_checkin_booking(p_booking_id uuid,p_segments jsonb)
returns integer language plpgsql security invoker set search_path=public as $$
declare count_rows integer;
begin
 if jsonb_typeof(p_segments) <> 'array' or jsonb_array_length(p_segments)>100
 then raise exception 'Invalid check-in segment manifest'; end if;

 -- Serialize overlapping reconciliations and notification generation.
 perform pg_advisory_xact_lock(hashtextextended('checkin:'||p_booking_id::text,0));

 update public.crm_checkin_schedules s set status='cancelled',updated_at=now()
 where s.booking_id=p_booking_id
   and not exists(select 1 from jsonb_array_elements(p_segments) v
      where v->>'segment_slot'=s.segment_slot);

 insert into public.crm_checkin_schedules(
  booking_id,segment_slot,source_segment_id,source_kind,passenger_name,booking_reference,
  airline_name,airline_code,pnr,origin_airport,destination_airport,flight_number,
  departure_local_date,departure_local_time,departure_timezone,departure_at,
  checkin_opens_at,checkin_window_hours,assigned_agent_id,team_id,
  status,review_reason,fingerprint,updated_at
 )
 select p_booking_id,x.segment_slot,x.source_segment_id,x.source_kind,x.passenger_name,x.booking_reference,
  x.airline_name,x.airline_code,x.pnr,x.origin_airport,x.destination_airport,x.flight_number,
  x.departure_local_date,x.departure_local_time,x.departure_timezone,x.departure_at,
  x.checkin_opens_at,x.checkin_window_hours,x.assigned_agent_id,x.team_id,
  x.status,x.review_reason,x.fingerprint,now()
 from jsonb_to_recordset(p_segments) as x(
  segment_slot text,source_segment_id uuid,source_kind text,passenger_name text,booking_reference text,
  airline_name text,airline_code text,pnr text,origin_airport text,destination_airport text,
  flight_number text,departure_local_date text,departure_local_time text,departure_timezone text,
  departure_at timestamptz,checkin_opens_at timestamptz,checkin_window_hours integer,
  assigned_agent_id uuid,team_id uuid,status text,review_reason text,fingerprint text)
 on conflict(booking_id,segment_slot) do update set
  source_segment_id=excluded.source_segment_id,source_kind=excluded.source_kind,
  passenger_name=excluded.passenger_name,booking_reference=excluded.booking_reference,
  airline_name=excluded.airline_name,airline_code=excluded.airline_code,pnr=excluded.pnr,
  origin_airport=excluded.origin_airport,destination_airport=excluded.destination_airport,
  flight_number=excluded.flight_number,departure_local_date=excluded.departure_local_date,
  departure_local_time=excluded.departure_local_time,departure_timezone=excluded.departure_timezone,
  departure_at=excluded.departure_at,checkin_opens_at=excluded.checkin_opens_at,
  checkin_window_hours=excluded.checkin_window_hours,assigned_agent_id=excluded.assigned_agent_id,
  team_id=excluded.team_id,status=excluded.status,review_reason=excluded.review_reason,
  fingerprint=excluded.fingerprint,updated_at=now()
 where public.crm_checkin_schedules.fingerprint is distinct from excluded.fingerprint
    or public.crm_checkin_schedules.status is distinct from excluded.status
    or public.crm_checkin_schedules.assigned_agent_id is distinct from excluded.assigned_agent_id
    or public.crm_checkin_schedules.team_id is distinct from excluded.team_id;

 -- A cancelled, unknown or not-yet-open schedule cannot remain an active check-in alert.
 update public.crm_checkin_notifications n set status='superseded',updated_at=now()
 from public.crm_checkin_schedules s
 where s.id=n.schedule_id and s.booking_id=p_booking_id
   and (s.status<>'scheduled' or s.checkin_opens_at>now())
   and n.status='active';

 -- Significant schedule updates re-open a previously read alert for the team when due.
 update public.crm_checkin_notification_user_state st
 set read_at=null,dismissed_at=null,updated_at=now()
 from public.crm_checkin_notifications n
 join public.crm_checkin_schedules s on s.id=n.schedule_id
 where st.notification_id=n.id and s.booking_id=p_booking_id
   and s.status='scheduled' and s.checkin_opens_at<=now() and s.departure_at>now()
   and n.status='superseded';

 select count(*) into count_rows from public.crm_checkin_schedules where booking_id=p_booking_id;
 return count_rows;
end $$;

-- Idempotent event materialization. No mail, SMS or external check-in action.
create function public.ft_emit_due_crm_checkin_notifications(p_limit integer default 500)
returns integer language plpgsql security invoker set search_path=public as $$
declare affected integer;
begin
 with due as (
  select s.id from public.crm_checkin_schedules s
  join public.bookings b on b.id=s.booking_id
  where s.status='scheduled' and s.departure_at>now()
   and s.checkin_opens_at<=now()
   and b.deleted_at is null and b.status='TICKETED'
   and not exists(select 1 from public.crm_checkin_dirty_bookings q where q.booking_id=b.id)
  order by s.checkin_opens_at,s.id
  limit least(greatest(p_limit,1),2000)
 ),upserted as (
  insert into public.crm_checkin_notifications(schedule_id,status,opened_at,updated_at)
  select id,'active',now(),now() from due
  on conflict(schedule_id) do update set status='active',updated_at=now()
  where public.crm_checkin_notifications.status='superseded'
  returning id
 )
 select count(*) into affected from upserted;
 return affected;
end $$;

-- All scope decisions are made by the authenticated Express back-office middleware.
-- These routines are service-role only; the browser never receives a Supabase secret.
create function public.ft_crm_checkin_feed(
 p_user_key text,p_scope text,p_staff_id uuid,p_team_id uuid,
 p_limit integer default 25,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path=public as $$
 with visible as (
  select n.id,n.opened_at,s.booking_id,s.passenger_name,s.booking_reference,s.pnr,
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
  'unreadCount',(select count(*) from visible where read_at is null),
  'totalCount',(select count(*) from visible),
  'items',coalesce((select jsonb_agg(to_jsonb(x) order by x.opened_at desc,x.id desc)
   from (select * from visible order by opened_at desc,id desc
         limit least(greatest(p_limit,1),100) offset greatest(p_offset,0)) x),'[]'::jsonb)
 );
$$;

create function public.ft_crm_checkin_set_state(
 p_id uuid,p_user_key text,p_action text,p_scope text,p_staff_id uuid,p_team_id uuid)
returns boolean language plpgsql security invoker set search_path=public as $$
begin
 if p_action not in ('read','unread','dismiss') then raise exception 'Invalid action'; end if;
 if not exists(
  select 1 from public.crm_checkin_notifications n
  join public.crm_checkin_schedules s on s.id=n.schedule_id
  join public.bookings b on b.id=s.booking_id
  where n.id=p_id and n.status='active' and s.status='scheduled'
   and b.status='TICKETED' and b.deleted_at is null
   and ((p_scope='ALL') or
      (p_scope='TEAM' and p_team_id is not null and b.team_id=p_team_id) or
      (p_scope='OWN' and p_staff_id is not null and b.assigned_agent_id=p_staff_id))
 ) then return false; end if;
 insert into public.crm_checkin_notification_user_state(notification_id,user_key,read_at,dismissed_at)
 values(p_id,p_user_key,case when p_action='read' then now() else null end,
   case when p_action='dismiss' then now() else null end)
 on conflict(notification_id,user_key) do update set
  read_at=case when p_action='read' then now()
               when p_action='unread' then null
               else public.crm_checkin_notification_user_state.read_at end,
  dismissed_at=case when p_action='dismiss' then now()
                    else public.crm_checkin_notification_user_state.dismissed_at end,
  updated_at=now();
 return true;
end $$;


create function public.ft_crm_checkin_bulk_state(
 p_user_key text,p_action text,p_scope text,p_staff_id uuid,p_team_id uuid)
returns integer language plpgsql security invoker set search_path=public as $
declare affected integer;
begin
 if p_action not in ('read','dismiss') then raise exception 'Invalid action'; end if;
 insert into public.crm_checkin_notification_user_state(notification_id,user_key,read_at,dismissed_at)
 select n.id,p_user_key,case when p_action='read' then now() else null end,
    case when p_action='dismiss' then now() else null end
 from public.crm_checkin_notifications n
 join public.crm_checkin_schedules s on s.id=n.schedule_id
 join public.bookings b on b.id=s.booking_id
 where n.status='active' and s.status='scheduled' and b.status='TICKETED'
  and b.deleted_at is null
  and ((p_scope='ALL') or
   (p_scope='TEAM' and p_team_id is not null and b.team_id=p_team_id) or
   (p_scope='OWN' and p_staff_id is not null and b.assigned_agent_id=p_staff_id))
 on conflict(notification_id,user_key) do update set
  read_at=case when p_action='read' then now()
   else public.crm_checkin_notification_user_state.read_at end,
  dismissed_at=case when p_action='dismiss' then now()
   else public.crm_checkin_notification_user_state.dismissed_at end,
  updated_at=now();
 get diagnostics affected=row_count;
 return affected;
end $;

-- Enqueue a single-use cron tick; do not store reusable HTTP credentials.
create function public.ft_enqueue_crm_checkin_tick()
returns bigint language plpgsql security invoker set search_path=public,extensions as $$
declare token text; request_id bigint;
begin
 delete from public.crm_checkin_worker_runs where scheduled_at<now()-interval '30 days';
 if exists(select 1 from public.crm_checkin_worker_runs
           where status='running' and claimed_at>now()-interval '5 minutes') then return null; end if;
 token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into public.crm_checkin_worker_runs(token_hash,expires_at)
 values(encode(sha256(convert_to(token,'UTF8')),'hex'),now()+interval '3 minutes');
 select net.http_post(
  url:='https://www.faretransit.com/api/internal/checkin-alerts/run',
  headers:='{"Content-Type":"application/json"}'::jsonb,
  body:=jsonb_build_object('tick',token),
  timeout_milliseconds:=120000
 ) into request_id;
 return request_id;
end $$;

create function public.ft_claim_crm_checkin_tick(p_token text)
returns uuid language plpgsql security invoker set search_path=public as $$
declare run_id uuid;
begin
 if p_token !~ '^[0-9a-f]{64}$' then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended('ft-crm-checkin-worker',0));
 if exists(select 1 from public.crm_checkin_worker_runs
           where status='running' and claimed_at>now()-interval '5 minutes') then return null; end if;
 update public.crm_checkin_worker_runs set status='failed',completed_at=now(),
  summary='{"error":"Worker lease expired"}'::jsonb
 where status='running' and claimed_at<=now()-interval '5 minutes';
 update public.crm_checkin_worker_runs set claimed_at=now(),status='running'
 where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
  and status='queued' and claimed_at is null and expires_at>now()
 returning id into run_id;
 return run_id;
end $$;

do $$ declare f text; begin
 foreach f in array array[
  'ft_mark_crm_checkin_dirty()','ft_ack_crm_checkin_dirty(uuid,timestamp with time zone)',
  'ft_reconcile_crm_checkin_booking(uuid,jsonb)',
  'ft_emit_due_crm_checkin_notifications(integer)',
  'ft_crm_checkin_feed(text,text,uuid,uuid,integer,integer)',
  'ft_crm_checkin_set_state(uuid,text,text,text,uuid,uuid)',
  'ft_crm_checkin_bulk_state(text,text,text,uuid,uuid)',
  'ft_enqueue_crm_checkin_tick()','ft_claim_crm_checkin_tick(text)'
 ] loop
  execute 'revoke execute on function public.'||f||' from public,anon,authenticated';
  execute 'grant execute on function public.'||f||' to service_role';
 end loop;
end $$;

-- Existing ticketed bookings need a one-time, bounded backfill.
insert into public.crm_checkin_dirty_bookings(booking_id)
select id from public.bookings where status='TICKETED' and deleted_at is null
on conflict(booking_id) do nothing;

-- Inactive until the matching backend build and smoke tests are approved.
select cron.schedule('crm-checkin-alerts-minute','* * * * *',
 'select public.ft_enqueue_crm_checkin_tick();');
select cron.alter_job(
 job_id:=(select jobid from cron.job where jobname='crm-checkin-alerts-minute'),
 active:=false
);
commit;
),
 window_hours integer not null check(window_hours between 1 and 72),
 source_url text,
 enabled boolean not null default true,
 updated_at timestamptz not null default now()
);

create table public.crm_checkin_worker_runs (
 id uuid primary key default gen_random_uuid(),
 token_hash text not null unique,
 scheduled_at timestamptz not null default now(),
 expires_at timestamptz not null,
 claimed_at timestamptz,
 completed_at timestamptz,
 status text not null default 'queued' check(status in ('queued','running','completed','failed')),
 summary jsonb
);

do $$ declare t text; begin
 foreach t in array array[
  'crm_checkin_dirty_bookings','crm_checkin_schedules','crm_checkin_notifications',
  'crm_checkin_notification_user_state','crm_checkin_worker_runs'
 ] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
end $$;

-- Any creation, cancellation, itinerary edit or reservation edit schedules a reconciliation.
create function public.ft_mark_crm_checkin_dirty() returns trigger
language plpgsql security invoker set search_path=public as $$
declare bid uuid;
begin
 if tg_op='UPDATE' and to_jsonb(new)=to_jsonb(old) then return new; end if;
 if tg_table_name='bookings' then
  bid:=case when tg_op='DELETE' then old.id else new.id end;
 else
  bid:=case when tg_op='DELETE' then old.booking_id else new.booking_id end;
 end if;
 if tg_op='DELETE' and tg_table_name='bookings' then return old; end if;
 insert into public.crm_checkin_dirty_bookings(booking_id,touched_at)
 values(bid,clock_timestamp())
 on conflict(booking_id) do update set touched_at=excluded.touched_at;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger ft_checkin_booking_dirty after insert or update of
 status,deleted_at,passenger_name,confirmation_code,airline_name,airline_code,
 airline_confirmation_number,airline_confirmation_code,assigned_agent_id,team_id
 on public.bookings for each row execute function public.ft_mark_crm_checkin_dirty();
create trigger ft_checkin_flight_dirty after insert or update or delete on public.flights
 for each row execute function public.ft_mark_crm_checkin_dirty();
create trigger ft_checkin_segment_dirty after insert or update or delete on public.booking_itinerary_segments
 for each row execute function public.ft_mark_crm_checkin_dirty();
create trigger ft_checkin_reservation_dirty after insert or update or delete on public.booking_airline_reservations
 for each row execute function public.ft_mark_crm_checkin_dirty();
create trigger ft_checkin_reservation_link_dirty after insert or update or delete on public.reservation_segments
 for each row execute function public.ft_mark_crm_checkin_dirty();

create function public.ft_ack_crm_checkin_dirty(p_booking_id uuid,p_touched_at timestamptz)
returns integer language plpgsql security invoker set search_path=public as $$
declare deleted_rows integer;
begin
 delete from public.crm_checkin_dirty_bookings
 where booking_id=p_booking_id and touched_at=p_touched_at;
 get diagnostics deleted_rows=row_count;
 return deleted_rows;
end $$;

-- A single transaction replaces the booking's active schedule projection.
-- "segment_slot" is a stable journey/leg slot, not a timestamp or row revision.
create function public.ft_reconcile_crm_checkin_booking(p_booking_id uuid,p_segments jsonb)
returns integer language plpgsql security invoker set search_path=public as $$
declare count_rows integer;
begin
 if jsonb_typeof(p_segments) <> 'array' or jsonb_array_length(p_segments)>100
 then raise exception 'Invalid check-in segment manifest'; end if;

 -- Serialize overlapping reconciliations and notification generation.
 perform pg_advisory_xact_lock(hashtextextended('checkin:'||p_booking_id::text,0));

 update public.crm_checkin_schedules s set status='cancelled',updated_at=now()
 where s.booking_id=p_booking_id
   and not exists(select 1 from jsonb_array_elements(p_segments) v
      where v->>'segment_slot'=s.segment_slot);

 insert into public.crm_checkin_schedules(
  booking_id,segment_slot,source_segment_id,source_kind,passenger_name,booking_reference,
  airline_name,airline_code,pnr,origin_airport,destination_airport,flight_number,
  departure_local_date,departure_local_time,departure_timezone,departure_at,
  checkin_opens_at,checkin_window_hours,assigned_agent_id,team_id,
  status,review_reason,fingerprint,updated_at
 )
 select p_booking_id,x.segment_slot,x.source_segment_id,x.source_kind,x.passenger_name,x.booking_reference,
  x.airline_name,x.airline_code,x.pnr,x.origin_airport,x.destination_airport,x.flight_number,
  x.departure_local_date,x.departure_local_time,x.departure_timezone,x.departure_at,
  x.checkin_opens_at,x.checkin_window_hours,x.assigned_agent_id,x.team_id,
  x.status,x.review_reason,x.fingerprint,now()
 from jsonb_to_recordset(p_segments) as x(
  segment_slot text,source_segment_id uuid,source_kind text,passenger_name text,booking_reference text,
  airline_name text,airline_code text,pnr text,origin_airport text,destination_airport text,
  flight_number text,departure_local_date text,departure_local_time text,departure_timezone text,
  departure_at timestamptz,checkin_opens_at timestamptz,checkin_window_hours integer,
  assigned_agent_id uuid,team_id uuid,status text,review_reason text,fingerprint text)
 on conflict(booking_id,segment_slot) do update set
  source_segment_id=excluded.source_segment_id,source_kind=excluded.source_kind,
  passenger_name=excluded.passenger_name,booking_reference=excluded.booking_reference,
  airline_name=excluded.airline_name,airline_code=excluded.airline_code,pnr=excluded.pnr,
  origin_airport=excluded.origin_airport,destination_airport=excluded.destination_airport,
  flight_number=excluded.flight_number,departure_local_date=excluded.departure_local_date,
  departure_local_time=excluded.departure_local_time,departure_timezone=excluded.departure_timezone,
  departure_at=excluded.departure_at,checkin_opens_at=excluded.checkin_opens_at,
  checkin_window_hours=excluded.checkin_window_hours,assigned_agent_id=excluded.assigned_agent_id,
  team_id=excluded.team_id,status=excluded.status,review_reason=excluded.review_reason,
  fingerprint=excluded.fingerprint,updated_at=now()
 where public.crm_checkin_schedules.fingerprint is distinct from excluded.fingerprint
    or public.crm_checkin_schedules.status is distinct from excluded.status
    or public.crm_checkin_schedules.assigned_agent_id is distinct from excluded.assigned_agent_id
    or public.crm_checkin_schedules.team_id is distinct from excluded.team_id;

 -- A cancelled, unknown or not-yet-open schedule cannot remain an active check-in alert.
 update public.crm_checkin_notifications n set status='superseded',updated_at=now()
 from public.crm_checkin_schedules s
 where s.id=n.schedule_id and s.booking_id=p_booking_id
   and (s.status<>'scheduled' or s.checkin_opens_at>now())
   and n.status='active';

 -- Significant schedule updates re-open a previously read alert for the team when due.
 update public.crm_checkin_notification_user_state st
 set read_at=null,dismissed_at=null,updated_at=now()
 from public.crm_checkin_notifications n
 join public.crm_checkin_schedules s on s.id=n.schedule_id
 where st.notification_id=n.id and s.booking_id=p_booking_id
   and s.status='scheduled' and s.checkin_opens_at<=now() and s.departure_at>now()
   and n.status='superseded';

 select count(*) into count_rows from public.crm_checkin_schedules where booking_id=p_booking_id;
 return count_rows;
end $$;

-- Idempotent event materialization. No mail, SMS or external check-in action.
create function public.ft_emit_due_crm_checkin_notifications(p_limit integer default 500)
returns integer language plpgsql security invoker set search_path=public as $$
declare affected integer;
begin
 with due as (
  select s.id from public.crm_checkin_schedules s
  join public.bookings b on b.id=s.booking_id
  where s.status='scheduled' and s.departure_at>now()
   and s.checkin_opens_at<=now()
   and b.deleted_at is null and b.status='TICKETED'
  order by s.checkin_opens_at,s.id
  limit least(greatest(p_limit,1),2000)
 ),upserted as (
  insert into public.crm_checkin_notifications(schedule_id,status,opened_at,updated_at)
  select id,'active',now(),now() from due
  on conflict(schedule_id) do update set status='active',updated_at=now()
  where public.crm_checkin_notifications.status='superseded'
  returning id
 )
 select count(*) into affected from upserted;
 return affected;
end $$;

-- All scope decisions are made by the authenticated Express back-office middleware.
-- These routines are service-role only; the browser never receives a Supabase secret.
create function public.ft_crm_checkin_feed(
 p_user_key text,p_scope text,p_staff_id uuid,p_team_id uuid,
 p_limit integer default 25,p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path=public as $$
 with visible as (
  select n.id,n.opened_at,s.booking_id,s.passenger_name,s.booking_reference,s.pnr,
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
  'unreadCount',(select count(*) from visible where read_at is null),
  'totalCount',(select count(*) from visible),
  'items',coalesce((select jsonb_agg(to_jsonb(x) order by x.opened_at desc,x.id desc)
   from (select * from visible order by opened_at desc,id desc
         limit least(greatest(p_limit,1),100) offset greatest(p_offset,0)) x),'[]'::jsonb)
 );
$$;

create function public.ft_crm_checkin_set_state(
 p_id uuid,p_user_key text,p_action text,p_scope text,p_staff_id uuid,p_team_id uuid)
returns boolean language plpgsql security invoker set search_path=public as $$
begin
 if p_action not in ('read','unread','dismiss') then raise exception 'Invalid action'; end if;
 if not exists(
  select 1 from public.crm_checkin_notifications n
  join public.crm_checkin_schedules s on s.id=n.schedule_id
  join public.bookings b on b.id=s.booking_id
  where n.id=p_id and n.status='active' and s.status='scheduled'
   and b.status='TICKETED' and b.deleted_at is null
   and ((p_scope='ALL') or
      (p_scope='TEAM' and p_team_id is not null and b.team_id=p_team_id) or
      (p_scope='OWN' and p_staff_id is not null and b.assigned_agent_id=p_staff_id))
 ) then return false; end if;
 insert into public.crm_checkin_notification_user_state(notification_id,user_key,read_at,dismissed_at)
 values(p_id,p_user_key,case when p_action='read' then now() else null end,
   case when p_action='dismiss' then now() else null end)
 on conflict(notification_id,user_key) do update set
  read_at=case when p_action='read' then now()
               when p_action='unread' then null
               else public.crm_checkin_notification_user_state.read_at end,
  dismissed_at=case when p_action='dismiss' then now()
                    else public.crm_checkin_notification_user_state.dismissed_at end,
  updated_at=now();
 return true;
end $$;


create function public.ft_crm_checkin_bulk_state(
 p_user_key text,p_action text,p_scope text,p_staff_id uuid,p_team_id uuid)
returns integer language plpgsql security invoker set search_path=public as $
declare affected integer;
begin
 if p_action not in ('read','dismiss') then raise exception 'Invalid action'; end if;
 insert into public.crm_checkin_notification_user_state(notification_id,user_key,read_at,dismissed_at)
 select n.id,p_user_key,case when p_action='read' then now() else null end,
    case when p_action='dismiss' then now() else null end
 from public.crm_checkin_notifications n
 join public.crm_checkin_schedules s on s.id=n.schedule_id
 join public.bookings b on b.id=s.booking_id
 where n.status='active' and s.status='scheduled' and b.status='TICKETED'
  and b.deleted_at is null
  and ((p_scope='ALL') or
   (p_scope='TEAM' and p_team_id is not null and b.team_id=p_team_id) or
   (p_scope='OWN' and p_staff_id is not null and b.assigned_agent_id=p_staff_id))
 on conflict(notification_id,user_key) do update set
  read_at=case when p_action='read' then now()
   else public.crm_checkin_notification_user_state.read_at end,
  dismissed_at=case when p_action='dismiss' then now()
   else public.crm_checkin_notification_user_state.dismissed_at end,
  updated_at=now();
 get diagnostics affected=row_count;
 return affected;
end $;

-- Enqueue a single-use cron tick; do not store reusable HTTP credentials.
create function public.ft_enqueue_crm_checkin_tick()
returns bigint language plpgsql security invoker set search_path=public,extensions as $$
declare token text; request_id bigint;
begin
 delete from public.crm_checkin_worker_runs where scheduled_at<now()-interval '30 days';
 if exists(select 1 from public.crm_checkin_worker_runs
           where status='running' and claimed_at>now()-interval '5 minutes') then return null; end if;
 token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into public.crm_checkin_worker_runs(token_hash,expires_at)
 values(encode(sha256(convert_to(token,'UTF8')),'hex'),now()+interval '3 minutes');
 select net.http_post(
  url:='https://www.faretransit.com/api/internal/checkin-alerts/run',
  headers:='{"Content-Type":"application/json"}'::jsonb,
  body:=jsonb_build_object('tick',token),
  timeout_milliseconds:=120000
 ) into request_id;
 return request_id;
end $$;

create function public.ft_claim_crm_checkin_tick(p_token text)
returns uuid language plpgsql security invoker set search_path=public as $$
declare run_id uuid;
begin
 if p_token !~ '^[0-9a-f]{64}$' then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended('ft-crm-checkin-worker',0));
 if exists(select 1 from public.crm_checkin_worker_runs
           where status='running' and claimed_at>now()-interval '5 minutes') then return null; end if;
 update public.crm_checkin_worker_runs set status='failed',completed_at=now(),
  summary='{"error":"Worker lease expired"}'::jsonb
 where status='running' and claimed_at<=now()-interval '5 minutes';
 update public.crm_checkin_worker_runs set claimed_at=now(),status='running'
 where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
  and status='queued' and claimed_at is null and expires_at>now()
 returning id into run_id;
 return run_id;
end $$;

do $$ declare f text; begin
 foreach f in array array[
  'ft_mark_crm_checkin_dirty()','ft_ack_crm_checkin_dirty(uuid,timestamp with time zone)',
  'ft_reconcile_crm_checkin_booking(uuid,jsonb)',
  'ft_emit_due_crm_checkin_notifications(integer)',
  'ft_crm_checkin_feed(text,text,uuid,uuid,integer,integer)',
  'ft_crm_checkin_set_state(uuid,text,text,text,uuid,uuid)',
  'ft_crm_checkin_bulk_state(text,text,text,uuid,uuid)',
  'ft_enqueue_crm_checkin_tick()','ft_claim_crm_checkin_tick(text)'
 ] loop
  execute 'revoke execute on function public.'||f||' from public,anon,authenticated';
  execute 'grant execute on function public.'||f||' to service_role';
 end loop;
end $$;

-- Existing ticketed bookings need a one-time, bounded backfill.
insert into public.crm_checkin_dirty_bookings(booking_id)
select id from public.bookings where status='TICKETED' and deleted_at is null
on conflict(booking_id) do nothing;

-- Inactive until the matching backend build and smoke tests are approved.
select cron.schedule('crm-checkin-alerts-minute','* * * * *',
 'select public.ft_enqueue_crm_checkin_tick();');
select cron.alter_job(
 job_id:=(select jobid from cron.job where jobname='crm-checkin-alerts-minute'),
 active:=false
);
commit;

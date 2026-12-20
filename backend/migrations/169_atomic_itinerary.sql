-- Run after auditing sequence conflicts. Any failed constraint rolls back the migration.
begin;
set local lock_timeout='3s';
alter table public.bookings add column itinerary_version bigint not null default 0;
alter table public.booking_itinerary_segments
 add column departure_at_utc timestamptz, add column arrival_at_utc timestamptz,
 add column departure_timezone text, add column arrival_timezone text,
 add column provider_segment_ref text,
 alter column segment_sequence set not null,
 add constraint ft_positive_position check (journey_index>0 and segment_sequence>0),
 add constraint ft_time_order check (arrival_at_utc>departure_at_utc),
 add constraint ft_segment_position unique(booking_id,journey_index,segment_sequence) deferrable initially deferred;
create table public.ft_itinerary_commits(
 booking_id uuid references public.bookings(id) on delete cascade,
 request_key text not null, revision bigint not null, payload jsonb not null,
 actor text not null, created_at timestamptz not null default now(),
 primary key(booking_id,request_key)
);
alter table public.ft_itinerary_commits enable row level security;
revoke all on public.ft_itinerary_commits from public,anon,authenticated;
grant select,insert on public.ft_itinerary_commits to service_role;

create function public.ft_replace_booking_itinerary(p_booking_id uuid,p_expected_version bigint,p_key text,p_rows jsonb,p_actor text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
 b public.bookings%rowtype; prior public.ft_itinerary_commits%rowtype;
 r public.booking_itinerary_segments%rowtype;
 keep uuid[]:='{}'; fresh uuid[]:='{}'; sid uuid; fid uuid;
 rev bigint; pos integer:=0; last_arrival timestamptz; last_airport text; last_j integer:=0; last_seq integer:=0;
begin
 select * into strict b from public.bookings where id=p_booking_id and deleted_at is null for update;
 if coalesce(length(p_key),0) not between 1 and 180 or coalesce(jsonb_array_length(p_rows),0)<1 then raise exception 'Invalid import'; end if;
 select * into prior from public.ft_itinerary_commits where booking_id=b.id and request_key=p_key;
 if found then
   if prior.revision<>b.itinerary_version then raise exception 'Stale retry' using errcode='40001'; end if;
   if prior.payload is distinct from p_rows then raise exception 'Key reused'; end if;
   return jsonb_build_object('revision',prior.revision,'replayed',true);
 end if;
 if p_expected_version is null or b.version is distinct from p_expected_version then raise exception 'Reload' using errcode='40001'; end if;
 if exists(select from public.reservation_segments where booking_id=b.id and flight_id is not null) then raise exception 'Review legacy reservation mappings'; end if;
 if b.status not in ('PENDING','DRAFT') or b.authorization_token is not null or b.authorized_at is not null
   or coalesce(b.authorization_status,'NOT_CREATED')<>'NOT_CREATED' then raise exception 'Authorization review required'; end if;
 if exists(select from public.ft_itinerary_commits where booking_id=b.id and revision=b.itinerary_version and payload=p_rows)
 then return jsonb_build_object('revision',b.itinerary_version,'replayed',true); end if;
 for r in select * from jsonb_populate_recordset(null::public.booking_itinerary_segments,p_rows) loop
  pos:=pos+1;
  if r.segment_order is distinct from pos or r.departure_at_utc is null or r.arrival_at_utc is null
    or r.origin_airport is null or r.destination_airport is null then raise exception 'Incomplete itinerary'; end if;
  if r.departure_at_utc<=last_arrival or r.arrival_at_utc<=r.departure_at_utc
    or r.journey_index not in (last_j,last_j+1) or r.segment_sequence is distinct from (case when last_j=r.journey_index then last_seq+1 else 1 end)
    or (last_j=r.journey_index and last_airport<>r.origin_airport) then raise exception 'Invalid connection'; end if;
  last_j:=r.journey_index; last_seq:=r.segment_sequence; last_airport:=r.destination_airport; last_arrival:=r.arrival_at_utc;
  select (array_agg(id))[1] into sid from public.booking_itinerary_segments
   where booking_id=b.id and carrier_code=r.carrier_code and flight_number=r.flight_number
   and origin_airport=r.origin_airport and destination_airport=r.destination_airport and departure_date=r.departure_date
   and left(departure_time,5)=left(r.departure_time,5) having count(*)=1;
  sid:=coalesce(sid,gen_random_uuid());
  if sid=any(keep) then raise exception 'Repeated segment'; end if;
  keep:=array_append(keep,sid);
  insert into public.booking_itinerary_segments as existing
  (id,booking_id,trip_type,direction,journey_index,journey_role,journey_direction,segment_sequence,segment_order,
   carrier_code,marketing_carrier_code,carrier_name,flight_number,origin_airport,destination_airport,departure_date,
   arrival_date,departure_time,arrival_time,departure_at_utc,arrival_at_utc,departure_timezone,arrival_timezone,
   operating_carrier,cabin,booking_class,provider_segment_ref,aircraft,duration,origin_city,destination_city)
  values(sid,b.id,r.trip_type,r.journey_direction,r.journey_index,r.journey_role,r.journey_direction,r.segment_sequence,pos,
   r.carrier_code,r.carrier_code,coalesce(nullif(r.carrier_name,''),r.carrier_code),r.flight_number,r.origin_airport,r.destination_airport,
   r.departure_date,r.arrival_date,r.departure_time,r.arrival_time,r.departure_at_utc,r.arrival_at_utc,r.departure_timezone,r.arrival_timezone,
   r.operating_carrier,r.cabin,r.booking_class,r.provider_segment_ref,r.aircraft,r.duration,coalesce(r.origin_city,r.origin_airport),coalesce(r.destination_city,r.destination_airport))
  on conflict(id) do update set trip_type=r.trip_type,direction=r.journey_direction,journey_direction=r.journey_direction,
   journey_index=r.journey_index,journey_role=r.journey_role,segment_sequence=r.segment_sequence,segment_order=pos,
   departure_at_utc=r.departure_at_utc,arrival_at_utc=r.arrival_at_utc,arrival_date=r.arrival_date,arrival_time=r.arrival_time,
   departure_timezone=r.departure_timezone,arrival_timezone=r.arrival_timezone,cabin=r.cabin,
   booking_class=coalesce(r.booking_class,existing.booking_class),operating_carrier=coalesce(r.operating_carrier,existing.operating_carrier),
   provider_segment_ref=coalesce(r.provider_segment_ref,existing.provider_segment_ref),aircraft=coalesce(r.aircraft,existing.aircraft),
   duration=r.duration,carrier_name=coalesce(r.carrier_name,existing.carrier_name),
   origin_city=coalesce(r.origin_city,existing.origin_city),destination_city=coalesce(r.destination_city,existing.destination_city),updated_at=now();
  update public.booking_itinerary_segments set arrival_next_day=r.arrival_date>r.departure_date,
   baggage_allowance=coalesce(r.baggage_allowance,baggage_allowance),terminal=coalesce(r.terminal,terminal),
   layover_duration=r.layover_duration,stop_count=coalesce(r.stop_count,0) where id=sid;
  insert into public.flights(booking_id,leg,trip_type,airline_name,carrier_code,flight_number,departure_airport,arrival_airport,
   departure_date,arrival_date,departure_time_str,arrival_time_str,cabin_class,stops,duration)
  values(b.id,case when r.journey_role='RETURN' then 'return' else 'outbound' end,case when r.trip_type='ROUND_TRIP' then 'round-trip' else 'one-way' end,
   coalesce(r.carrier_name,r.carrier_code),r.carrier_code,r.flight_number,r.origin_airport,r.destination_airport,
   r.departure_date,r.arrival_date,r.departure_time,r.arrival_time,r.cabin,0,r.duration) returning id into fid;
  fresh:=array_append(fresh,fid);
 end loop;
 if exists(select from public.reservation_segments where booking_id=b.id and segment_id<>all(keep)) then raise exception 'Review obsolete reservation mappings'; end if;
 delete from public.booking_itinerary_segments where booking_id=b.id and id<>all(keep);
 delete from public.flights where booking_id=b.id and id<>all(fresh);
 if (select count(*) from public.booking_itinerary_segments where booking_id=b.id)<>pos
 or (select count(*) from public.flights where booking_id=b.id)<>pos then raise exception 'Replacement mismatch'; end if;
 update public.bookings set itinerary_version=b.itinerary_version+1,itinerary_type=p_rows->0->>'trip_type',
  airline_code=p_rows->0->>'carrier_code',airline_name=coalesce(p_rows->0->>'carrier_name',p_rows->0->>'carrier_code'),
  booking_revision=b.booking_revision+1,version=coalesce(b.version,0)+1,updated_at=now()
  where id=b.id returning itinerary_version into rev;
 insert into public.ft_itinerary_commits(booking_id,request_key,revision,payload,actor) values(b.id,p_key,rev,p_rows,p_actor);
 -- Migration 167 queues the check-in reconciliation in this same transaction.
 return jsonb_build_object('revision',rev,'replayed',false);
end $$;
revoke all on function public.ft_replace_booking_itinerary(uuid,bigint,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.ft_replace_booking_itinerary(uuid,bigint,text,jsonb,text) to service_role;
notify pgrst,'reload schema';
commit;

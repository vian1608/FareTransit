-- Keep legitimate itinerary/passenger concurrency protection without
-- treating unrelated booking metadata updates as an itinerary change.
begin;

create or replace function public.ft_current_change_source_digest(p_booking_id uuid)
returns text
language sql stable security invoker set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(
   (select jsonb_agg(jsonb_build_array(t.id,t.first_name,t.middle_name,t.last_name,t.role) order by t.id)
      from public.travellers t where t.booking_id=p_booking_id),
   (select jsonb_agg(jsonb_build_array(s.id,s.segment_order,s.carrier_code,s.flight_number,
      s.origin_airport,s.destination_airport,s.departure_date,s.departure_time,
      s.arrival_date,s.arrival_time,s.cabin,s.baggage_allowance) order by s.id)
      from public.booking_itinerary_segments s where s.booking_id=p_booking_id),
   (select jsonb_agg(jsonb_build_array(f.id,f.leg,f.carrier_code,f.flight_number,
      f.departure_airport,f.arrival_airport,f.departure_date,f.departure_time_str,
      f.arrival_date,f.arrival_time_str,f.cabin_class) order by f.id)
      from public.flights f where f.booking_id=p_booking_id)
 )::text,'UTF8')),'hex')
$$;
revoke all on function public.ft_current_change_source_digest(uuid) from public,anon,authenticated;
grant execute on function public.ft_current_change_source_digest(uuid) to service_role;

do $patch$
declare source text; updated text;
begin
 source:=pg_get_functiondef('public.ft_guard_change()'::regprocedure);
 if position($needle$ and b.updated_at=(new.quote->>'revision')::timestamptz for share)$needle$ in source)=0
    or position($needle2$elsif old.source_digest is not null and old.source_digest<>fingerprint then raise exception 'Itinerary changed'; end if;$needle2$ in source)=0
 then raise exception 'Unexpected ft_guard_change implementation. Review guard manually; no protection has been removed.'; end if;
 updated:=replace(source,
   $needle$ and b.updated_at=(new.quote->>'revision')::timestamptz for share)$needle$,
   $replacement$ for share)$replacement$);
 updated:=replace(updated,
   $needle2$elsif old.source_digest is not null and old.source_digest<>fingerprint then raise exception 'Itinerary changed'; end if;$needle2$,
   $replacement2$elsif old.source_digest is not null and old.source_digest<>fingerprint then
     raise exception 'Itinerary changed';
    elsif old.source_digest is null and not exists(
     select 1 from public.bookings b where b.id=new.booking_id
     and b.updated_at=(new.quote->>'revision')::timestamptz
    ) then raise exception 'Booking changed';
    end if;$replacement2$);
 execute updated;
end $patch$;

notify pgrst,'reload schema';
commit;
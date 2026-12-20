-- Run inside a transaction. The nested exception discards the entire fixture.
do $test$
declare
 bid uuid:=gen_random_uuid();
 legs jsonb:='[{"trip_type":"ONE_WAY","journey_direction":"outbound","journey_role":"OUTBOUND","journey_index":1,"segment_sequence":1,"segment_order":1,"carrier_code":"DL","flight_number":"101","origin_airport":"SYR","destination_airport":"ATL","departure_date":"2027-01-05","departure_time":"08:00","arrival_date":"2027-01-05","arrival_time":"10:00","departure_at_utc":"2027-01-05T13:00Z","arrival_at_utc":"2027-01-05T15:00Z","cabin":"Economy"}]';
 result jsonb;
begin
 begin
  insert into public.bookings(id,confirmation_code,passenger_name,email,total_amount,status,itinerary_type,version)
  values(bid,'FT'||lpad((floor(random()*1000000))::text,6,'0'),'TEST','test@example.invalid',0,'PENDING','ONE_WAY',1);
  perform public.ft_replace_booking_itinerary(bid,1,'first',legs,'qa');
  result:=public.ft_replace_booking_itinerary(bid,1,'first',legs,'qa');
  if result->>'replayed'<>'true' then raise exception 'retry failed'; end if;
  begin
   perform public.ft_replace_booking_itinerary(bid,1,'stale',legs,'qa');
   raise exception 'accepted stale';
  exception when serialization_failure then null; end;
  begin
   perform public.ft_replace_booking_itinerary(bid,2,'bad',legs||legs,'qa');
   raise exception 'accepted invalid' using errcode='22000';
  exception when raise_exception then null; end;
  if (select count(*) from public.flights where booking_id=bid)<>1 then raise exception 'rollback failed'; end if;
  perform public.ft_replace_booking_itinerary(bid,2,'next',jsonb_set(legs,'{0,flight_number}','"202"'),'qa');
  if (select flight_number from public.booking_itinerary_segments where booking_id=bid) is distinct from '202'
    or (select flight_number from public.flights where booking_id=bid) is distinct from '202'
    or (select version from public.bookings where id=bid)<>3 then raise exception 'replacement failed'; end if;
  raise exception 'discard fixture' using errcode='Z9001';
 exception when sqlstate 'Z9001' then null; end;
end $test$;

alter table public.ft_flight_changes add column recipient text, add column source_digest text;
grant update(recipient) on public.ft_flight_changes to service_role;
create unique index ft_change_order on public.ft_flight_changes ((quote->>'order'));
create unique index ft_change_checkout on public.ft_flight_changes ((quote->>'checkout')) where quote->>'checkout' is not null;

create or replace function public.ft_guard_change() returns trigger language plpgsql set search_path='' as $$
declare fingerprint text;
begin
 if tg_op='UPDATE' then
  if old.quote is distinct from new.quote or old.source_digest is distinct from new.source_digest
   or (old.recipient is distinct from new.recipient and not (old.state='pending' and new.state='pending' and old.token_hash<>new.token_hash))
   or (old.events is distinct from new.events and (jsonb_array_length(new.events)<>jsonb_array_length(old.events)+1 or new.events - (-1) <> old.events))
  then raise exception 'Invalid evidence update'; end if;
 end if;
 if tg_op='UPDATE' and old.state='pending' and new.state='pending'
 and old.expires_at>now() and old.token_hash is not null and new.token_hash ~ '^[0-9a-f]{64}$'
 and new.token_hash<>old.token_hash and old.consent is null and old.settlement is null
 and (to_jsonb(new)-'token_hash'-'recipient')=(to_jsonb(old)-'token_hash'-'recipient') then
 null; -- Only a token rotation. The existing booking check below still applies.
 elsif tg_op='UPDATE' and new.state=old.state and old.state in ('approved','review')
 and old.consent->>'action'='approve' and old.settlement is null
 and new.events<>old.events and new.events->-1->>'state' in ('processing','failed')
 and (to_jsonb(new)-'events')=(to_jsonb(old)-'events') then
 null;
 elsif tg_op='UPDATE' then
 if (old.consent is not null and old.consent is distinct from new.consent)
 or (old.settlement is not null and old.settlement is distinct from new.settlement)
 or old.state in ('recorded','declined','void') or
 not (case old.state when 'pending' then new.state in ('void','approved','declined')
 when 'approved' then new.state in ('paid','review','recorded')
 when 'paid' then new.state in ('review','recorded')
 when 'review' then new.state in ('void','recorded','paid') else false end)
 then raise exception 'Invalid transition'; end if;
 if new.state='approved' and (new.consent is null or old.expires_at<=now()) then raise exception 'Invalid approval'; end if;
 if new.state='recorded' and (new.reissue is null or (new.quote->>'total')::int>0 and new.settlement is null) then raise exception 'Unverified'; end if;
 new.token_hash:=null;
 end if;
 if new.state in ('pending','approved','paid','recorded') and not exists(
 select 1 from public.bookings b where b.id=new.booking_id and b.deleted_at is null and b.status='TICKETED'
 and b.updated_at=(new.quote->>'revision')::timestamptz for share)
 then raise exception 'Booking changed'; end if;
 if new.state in ('pending','approved','paid','recorded') then
  select encode(sha256(convert_to(jsonb_build_array(
   (select jsonb_agg(jsonb_build_array(t.id,t.first_name,t.middle_name,t.last_name,t.role) order by t.id) from public.travellers t where t.booking_id=new.booking_id),
   (select jsonb_agg(jsonb_build_array(s.id,s.segment_order,s.carrier_code,s.flight_number,s.origin_airport,s.destination_airport,s.departure_date,s.departure_time,s.arrival_date,s.arrival_time,s.cabin,s.baggage_allowance) order by s.id) from public.booking_itinerary_segments s where s.booking_id=new.booking_id),
   (select jsonb_agg(jsonb_build_array(f.id,f.leg,f.carrier_code,f.flight_number,f.departure_airport,f.arrival_airport,f.departure_date,f.departure_time_str,f.arrival_date,f.arrival_time_str,f.cabin_class) order by f.id) from public.flights f where f.booking_id=new.booking_id)
  )::text,'UTF8')),'hex') into fingerprint;
  if tg_op='INSERT' then new.source_digest:=fingerprint;
  elsif old.source_digest is not null and old.source_digest<>fingerprint then raise exception 'Itinerary changed'; end if;
 end if;
 if new.state='approved' and new.quote->>'termsVersion' is not null and
 (new.recipient is null or new.consent->>'recipient' is distinct from new.recipient
 or new.consent->>'action' is distinct from 'approve' or new.consent->>'amountCents' is distinct from new.quote->>'total'
 or new.consent->>'termsVersion' is distinct from new.quote->>'termsVersion'
 or new.quote->>'method'='contact') then raise exception 'Invalid consent'; end if;
 if new.state='paid' and (new.settlement->>'cents' is distinct from new.quote->>'total' or new.consent->>'action' is distinct from 'approve') then raise exception 'Invalid payment'; end if;
 return new;
end $$;
notify pgrst,'reload schema';


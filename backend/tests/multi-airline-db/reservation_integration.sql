-- Isolated integration test only. Run against a disposable PostgreSQL database.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.bookings(id uuid primary key,version integer not null default 1,deleted_at timestamptz);
create table public.flights(id uuid primary key,booking_id uuid not null references public.bookings(id));
create table public.booking_itinerary_segments(id uuid primary key,booking_id uuid not null references public.bookings(id));
create table public.travellers(id uuid primary key,booking_id uuid not null references public.bookings(id));
grant usage on schema public to anon,authenticated,service_role;
grant select,update on public.bookings to service_role;
grant select on public.flights,public.booking_itinerary_segments,public.travellers to service_role;
\ir ../../migrations/151_multi_airline_reservations.sql
insert into public.bookings(id) values('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into public.flights(id,booking_id) values
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000002');
insert into public.travellers(id,booking_id) values
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000002');
do $test$ begin
 if has_table_privilege('anon','public.booking_airline_reservations','SELECT') or has_table_privilege('authenticated','public.reservation_tickets','SELECT') or has_function_privilege('anon','public.ft_save_airline_reservations(uuid,integer,integer,text,jsonb)','EXECUTE') then raise exception 'Unauthorized access'; end if;
end $test$;
set role service_role;
do $test$
declare
 b uuid:='00000000-0000-4000-8000-000000000001';
 groups jsonb:='[
 {"carrier":"AS","pnr":"ABC123","segments":[{"source":"flight","id":"00000000-0000-4000-8000-000000000011"}],"tickets":[{"passengerId":"00000000-0000-4000-8000-000000000021","ticketNumber":"0270000000001","issuingCarrier":"AS"}]},
 {"carrier":"DL","pnr":"DEF456","segments":[{"source":"flight","id":"00000000-0000-4000-8000-000000000012"}],"tickets":[{"passengerId":"00000000-0000-4000-8000-000000000021","ticketNumber":"0060000000001","issuingCarrier":"DL"}]}
 ]';
begin
 if public.ft_save_airline_reservations(b,0,1,'test',groups)<>1 then raise exception 'First revision not saved'; end if;
 if public.ft_save_airline_reservations(b,1,1,'test',groups)<>2 then raise exception 'Second revision not saved'; end if;
 if (select count(*) from public.booking_airline_reservation_revisions where booking_id=b)<>2 then raise exception 'Revision history missing'; end if;
 if (select count(*) from public.reservation_tickets where booking_id=b)<>4 then raise exception 'Issued ticket history missing'; end if;
 begin perform public.ft_save_airline_reservations(b,1,1,'test',groups);raise exception 'Stale revision accepted';exception when serialization_failure then null;end;
 begin perform public.ft_save_airline_reservations(b,2,0,'test',groups);raise exception 'Stale booking accepted';exception when serialization_failure then null;end;
 begin perform public.ft_save_airline_reservations(b,2,1,'test',jsonb_set(groups,'{0,segments,0,id}','"00000000-0000-4000-8000-000000000013"'));raise exception 'Cross-booking segment accepted';exception when foreign_key_violation then null;end;
 begin perform public.ft_save_airline_reservations(b,2,1,'test',jsonb_set(groups,'{0,tickets,0,passengerId}','"00000000-0000-4000-8000-000000000022"'));raise exception 'Cross-booking passenger accepted';exception when foreign_key_violation then null;end;
 if (select count(*) from public.booking_airline_reservation_revisions where booking_id=b)<>2 then raise exception 'Failed save altered history'; end if;
end $test$;
reset role;

-- Multi-reservation ticketing: additive; no legacy values are guessed or overwritten.
begin;
create unique index if not exists ft_flights_booking_id_id on public.flights(booking_id,id);
create unique index if not exists ft_segments_booking_id_id on public.booking_itinerary_segments(booking_id,id);
create unique index if not exists ft_travellers_booking_id_id on public.travellers(booking_id,id);

create table public.booking_airline_reservations (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references public.bookings(id) on delete restrict,
 airline_code text not null check (airline_code ~ '^[A-Z0-9]{2,3}$'),
 confirmation_code text check (confirmation_code is null or confirmation_code ~ '^[A-Z0-9]{6}$'),
 reservation_status text not null default 'draft' check (reservation_status in ('draft','verified','cancelled')),
 verified_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(booking_id,id),
 check (reservation_status <> 'verified' or (confirmation_code is not null and verified_at is not null))
);
create index ft_reservations_booking on public.booking_airline_reservations(booking_id);

-- The CRM uses canonical itinerary rows when available and legacy flights otherwise.
-- Exactly one source is required. Composite foreign keys prohibit cross-booking links.
create table public.reservation_segments (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null,
 reservation_id uuid not null,
 flight_id uuid,
 segment_id uuid,
 foreign key(booking_id,reservation_id) references public.booking_airline_reservations(booking_id,id) on delete restrict,
 foreign key(booking_id,flight_id) references public.flights(booking_id,id) on delete restrict,
 foreign key(booking_id,segment_id) references public.booking_itinerary_segments(booking_id,id) on delete restrict,
 check ((flight_id is not null) <> (segment_id is not null)),
 unique(reservation_id,flight_id),
 unique(reservation_id,segment_id)
);
create index ft_reservation_segments_booking on public.reservation_segments(booking_id);
create table public.reservation_tickets (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null,
 reservation_id uuid not null,
 passenger_id uuid not null,
 ticket_number text not null check(ticket_number ~ '^[0-9]{13}$'),
 issuing_airline_code text not null check(issuing_airline_code ~ '^[A-Z0-9]{2,3}$'),
 issued_at timestamptz,
 ticket_status text not null default 'issued' check(ticket_status in ('issued','voided','refunded','exchanged')),
 created_at timestamptz not null default now(),
 foreign key(booking_id,reservation_id) references public.booking_airline_reservations(booking_id,id) on delete restrict,
 foreign key(booking_id,passenger_id) references public.travellers(booking_id,id) on delete restrict,
 unique(reservation_id,passenger_id,ticket_number)
);
create unique index ft_active_ticket_per_reservation_passenger on public.reservation_tickets(reservation_id,passenger_id) where ticket_status='issued';
create index ft_reservation_tickets_booking on public.reservation_tickets(booking_id);

-- Only server-side service-role calls are allowed. CRM authorization remains in server middleware.
alter table public.booking_airline_reservations enable row level security;
alter table public.reservation_segments enable row level security;
alter table public.reservation_tickets enable row level security;
revoke all on public.booking_airline_reservations,public.reservation_segments,public.reservation_tickets from public,anon,authenticated;
grant select,insert,update,delete on public.booking_airline_reservations,public.reservation_segments,public.reservation_tickets to service_role;

-- Immutable revisions let operators review prior values without rewriting sent PDFs.
create table public.booking_airline_reservation_revisions (
 booking_id uuid not null references public.bookings(id) on delete restrict,
 revision integer not null check(revision>0),
 actor text not null,
 snapshot jsonb not null,
 created_at timestamptz not null default now(),
 primary key(booking_id,revision)
);
alter table public.booking_airline_reservation_revisions enable row level security;
revoke all on public.booking_airline_reservation_revisions from public,anon,authenticated;
grant select,insert on public.booking_airline_reservation_revisions to service_role;

-- Service-role only, single transaction, booking lock and optimistic revision.
-- Old relational rows can be superseded but every saved revision is retained.
create function public.ft_save_airline_reservations(p_booking uuid,p_expected_revision integer,p_expected_booking_version integer,p_actor text,p_reservations jsonb)
returns integer language plpgsql security invoker set search_path='' as $fn$
declare
 v_revision integer;
 v_booking_version integer;
 v_reservation uuid;
 v_group jsonb;
 v_link jsonb;
 v_ticket jsonb;
begin
 select version into v_booking_version from public.bookings where id=p_booking and deleted_at is null for update;
 if not found then raise exception 'Booking not available' using errcode='P0002'; end if;
 if v_booking_version is distinct from p_expected_booking_version then raise exception 'Booking changed; reload' using errcode='40001'; end if;
 select coalesce(max(revision),0) into v_revision from public.booking_airline_reservation_revisions where booking_id=p_booking;
 if v_revision is distinct from p_expected_revision then raise exception 'Reservations changed; reload' using errcode='40001'; end if;
 if jsonb_typeof(p_reservations) is distinct from 'array' or jsonb_array_length(p_reservations) not between 1 and 30 then raise exception 'Invalid reservation count' using errcode='22023'; end if;
 delete from public.reservation_tickets where booking_id=p_booking;
 delete from public.reservation_segments where booking_id=p_booking;
 delete from public.booking_airline_reservations where booking_id=p_booking;
 for v_group in select value from jsonb_array_elements(p_reservations) loop
  insert into public.booking_airline_reservations(booking_id,airline_code,confirmation_code,reservation_status,verified_at)
  values(p_booking,v_group->>'carrier',nullif(v_group->>'pnr',''),'draft',null) returning id into v_reservation;
  for v_link in select value from jsonb_array_elements(v_group->'segments') loop
   insert into public.reservation_segments(booking_id,reservation_id,flight_id,segment_id)
   values(p_booking,v_reservation,case when v_link->>'source'='flight' then (v_link->>'id')::uuid end,case when v_link->>'source'='segment' then (v_link->>'id')::uuid end);
  end loop;
  for v_ticket in select value from jsonb_array_elements(v_group->'tickets') loop
   if coalesce(v_ticket->>'ticketNumber','')<>'' then
    insert into public.reservation_tickets(booking_id,reservation_id,passenger_id,ticket_number,issuing_airline_code)
    values(p_booking,v_reservation,(v_ticket->>'passengerId')::uuid,v_ticket->>'ticketNumber',v_ticket->>'issuingCarrier');
   end if;
  end loop;
 end loop;
 insert into public.booking_airline_reservation_revisions(booking_id,revision,actor,snapshot)
 values(p_booking,v_revision+1,left(coalesce(p_actor,'owner'),254),p_reservations);
 return v_revision+1;
end $fn$;
revoke execute on function public.ft_save_airline_reservations(uuid,integer,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.ft_save_airline_reservations(uuid,integer,integer,text,jsonb) to service_role;

commit;

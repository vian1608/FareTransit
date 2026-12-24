begin;
create table public.ft_flight_changes(
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null,
 created_at timestamptz not null default now(), expires_at timestamptz not null,
 actor text not null, quote jsonb not null, token_hash text unique,
 state text not null default 'pending' check(state in ('pending','approved','declined','void','paid','recorded','review')),
 consent jsonb, settlement jsonb, reissue jsonb, events jsonb not null default '[]');
create unique index ft_one_open_change on public.ft_flight_changes(booking_id) where state in ('pending','approved','paid','review');
create unique index ft_unique_change_receipt on public.ft_flight_changes(lower(settlement->>'reference'));
alter table public.ft_flight_changes enable row level security;
revoke all on public.ft_flight_changes from public,anon,authenticated,service_role;
grant select,insert,update(state,consent,settlement,reissue,token_hash,events) on public.ft_flight_changes to service_role;
create function public.ft_guard_change() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' then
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
 return new;
end $$;
create trigger ft_guard_change before insert or update on public.ft_flight_changes for each row execute function public.ft_guard_change();
notify pgrst,'reload schema';
commit;

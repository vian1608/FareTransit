begin;
create table public.ft_change_mail_log(
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null, change_id uuid not null, actor text not null,
 recipient text not null, kind text not null check(kind in ('copy','approval')),
 created_at timestamptz not null default now(),
 outcome text not null default 'unconfirmed', provider_id text,
 unique(change_id, id)
);
create index ft_change_mail_lookup on public.ft_change_mail_log(booking_id,created_at desc);
alter table public.ft_change_mail_log enable row level security;
revoke all on public.ft_change_mail_log from public,anon,authenticated,service_role;
grant select,insert,update(outcome,provider_id) on public.ft_change_mail_log to service_role;
create function public.ft_log_change_mail() returns trigger language plpgsql set search_path='' as $$
begin
 perform 1 from public.ft_flight_changes where id=new.change_id and booking_id=new.booking_id for update;
 if not found then raise exception 'Request unavailable'; end if;
 if exists(select 1 from public.ft_change_mail_log where change_id=new.change_id and created_at>now()-interval '30 seconds') then raise exception 'Wait before resending'; end if;
 return new;
end $$;
create trigger ft_log_change_mail before insert on public.ft_change_mail_log for each row execute function public.ft_log_change_mail();
create or replace function public.ft_guard_change() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and old.state='pending' and new.state='pending'
 and old.expires_at>now() and old.token_hash is not null and new.token_hash ~ '^[0-9a-f]{64}$'
 and new.token_hash<>old.token_hash and old.consent is null and old.settlement is null
 and (to_jsonb(new)-'token_hash')=(to_jsonb(old)-'token_hash') then
 null; -- Only a token rotation. The existing booking check below still applies.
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
 return new;
end $$;
notify pgrst,'reload schema';
commit;

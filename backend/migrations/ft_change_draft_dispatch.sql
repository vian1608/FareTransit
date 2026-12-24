-- Durable reviewed drafts and one immutable provider dispatch per change.
-- Existing payment-link uniqueness, change evidence and approval guards remain intact.
begin;
create table public.ft_change_drafts (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references public.bookings(id),
 revision integer not null default 1 check(revision>0),
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 snapshot jsonb not null,
 state text not null default 'draft' check(state in ('draft','sending','failed','uncertain','sent','archived')),
 request_id uuid unique references public.ft_flight_changes(id),
 actor text not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 saved_at timestamptz
);
create unique index ft_one_active_change_draft on public.ft_change_drafts(booking_id)
 where state in ('draft','sending','failed','uncertain');
create table public.ft_change_dispatches (
 draft_id uuid primary key references public.ft_change_drafts(id),
 request_id uuid not null unique references public.ft_flight_changes(id),
 payload jsonb not null,
 idempotency_key text not null unique,
 created_at timestamptz not null default now(),
 provider_id text unique,
 accepted_at timestamptz,
 last_attempt_at timestamptz,
 last_error text,
 attempts integer not null default 0
);
alter table public.ft_change_drafts enable row level security;
alter table public.ft_change_dispatches enable row level security;
revoke all on public.ft_change_drafts,public.ft_change_dispatches from public,anon,authenticated,service_role;
grant select,insert,update on public.ft_change_drafts to service_role;
grant select,insert,update on public.ft_change_dispatches to service_role;

-- Lock the reviewed draft, create the authorization and record the exact message in one transaction.
create function public.ft_claim_change_dispatch(p_booking uuid,p_draft uuid,p_revision integer,p_fingerprint text,
 p_quote jsonb,p_recipient text,p_actor text,p_expires timestamptz,p_token_hash text,p_payload jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare d public.ft_change_drafts; m public.ft_change_dispatches; rid uuid; r public.ft_flight_changes;
begin
 select * into d from public.ft_change_drafts where id=p_draft and booking_id=p_booking for update;
 if not found then raise exception 'FT_DRAFT_NOT_FOUND'; end if;
 if d.revision<>p_revision or d.fingerprint<>p_fingerprint then raise exception 'FT_DRAFT_CHANGED'; end if;
 if d.state='archived' then raise exception 'FT_DRAFT_CHANGED'; end if;
 if d.request_id is null then
   if d.state<>'draft' then raise exception 'FT_DRAFT_CHANGED'; end if;
   if (p_quote-'requestStatus'-'mailJourneys'-'billingRecipient') is distinct from (d.snapshot->'quote') then raise exception 'FT_DRAFT_CHANGED'; end if;
   if p_recipient is distinct from d.snapshot->'mail'->>'to' then raise exception 'FT_DRAFT_CHANGED'; end if;
   insert into public.ft_flight_changes(booking_id,recipient,quote,actor,expires_at,token_hash)
    values(p_booking,p_recipient,p_quote,p_actor,p_expires,p_token_hash) returning id into rid;
   insert into public.ft_change_dispatches(draft_id,request_id,payload,idempotency_key)
    values(d.id,rid,p_payload,'ft-change/'||d.id::text);
   update public.ft_change_drafts set request_id=rid,state='sending',updated_at=now() where id=d.id;
 else rid:=d.request_id;
 end if;
 select * into m from public.ft_change_dispatches where draft_id=d.id;
 if m.provider_id is not null then return to_jsonb(m); end if;
 select * into r from public.ft_flight_changes where id=rid and booking_id=p_booking for update;
 if not found or r.state<>'pending' or r.expires_at<=now() or m.created_at<=now()-interval '23 hours'
 then raise exception 'FT_DISPATCH_EXPIRED'; end if;
 -- A concurrent caller is allowed to use the exact same payload and provider idempotency key.
 update public.ft_change_dispatches set last_attempt_at=now(),attempts=attempts+1 where draft_id=d.id returning * into m;
 update public.ft_change_drafts set state='sending',updated_at=now() where id=d.id;
 return to_jsonb(m);
end $$;

create function public.ft_finish_change_dispatch(p_booking uuid,p_draft uuid,p_provider_id text,p_result text,p_reference text)
returns jsonb language plpgsql set search_path='' as $$
declare d public.ft_change_drafts; m public.ft_change_dispatches;
begin
 select * into d from public.ft_change_drafts where id=p_draft and booking_id=p_booking for update;
 if not found or d.request_id is null then raise exception 'FT_DRAFT_NOT_FOUND'; end if;
 select * into m from public.ft_change_dispatches where draft_id=d.id for update;
 if m.provider_id is not null then return to_jsonb(m); end if;
 if p_result='sent' and nullif(p_provider_id,'') is not null then
   insert into public.ft_change_activity(change_id,kind,actor,reference) values(d.request_id,'sent',d.actor,p_reference);
   update public.ft_change_dispatches set provider_id=p_provider_id,accepted_at=now(),last_error=null where draft_id=d.id returning * into m;
   update public.ft_change_drafts set state='sent',updated_at=now() where id=d.id;
 elsif p_result in ('failed','uncertain') and p_provider_id is null then
   update public.ft_change_dispatches set last_error=left(p_result,40) where draft_id=d.id returning * into m;
   update public.ft_change_drafts set state=p_result,updated_at=now() where id=d.id;
 else raise exception 'FT_DISPATCH_RESULT_INVALID'; end if;
 return to_jsonb(m);
end $$;
revoke all on function public.ft_claim_change_dispatch(uuid,uuid,integer,text,jsonb,text,text,timestamptz,text,jsonb) from public,anon,authenticated;
revoke all on function public.ft_finish_change_dispatch(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.ft_claim_change_dispatch(uuid,uuid,integer,text,jsonb,text,text,timestamptz,text,jsonb) to service_role;
grant execute on function public.ft_finish_change_dispatch(uuid,uuid,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;

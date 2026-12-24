-- Flight-change drafts and transactional, idempotent dispatch reservations.
-- Deploy before the corresponding backend. No existing booking rows are modified.
begin;

create table if not exists public.ft_change_drafts(
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id),
  actor text not null,
  revision integer not null default 1 check(revision>0),
  workflow_step integer not null default 0 check(workflow_step between 0 and 3),
  state text not null default 'draft' check(state in ('draft','ready','sending','failed','uncertain','sent','archived')),
  source_signature text not null,
  snapshot jsonb not null default '{}'::jsonb check(jsonb_typeof(snapshot)='object'),
  request_id uuid references public.ft_flight_changes(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists ft_one_active_change_draft on public.ft_change_drafts(booking_id)
  where state in ('draft','ready','sending','failed','uncertain');
create index if not exists ft_change_draft_booking_history on public.ft_change_drafts(booking_id,created_at desc);

create table if not exists public.ft_change_dispatches(
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null unique references public.ft_change_drafts(id),
  booking_id uuid not null references public.bookings(id),
  request_id uuid not null unique references public.ft_flight_changes(id),
  idempotency_key text not null unique,
  recipient text not null,
  email_payload jsonb not null check(jsonb_typeof(email_payload)='object'),
  state text not null default 'sending' check(state in ('sending','failed','uncertain','sent')),
  attempts integer not null default 1,
  attempted_at timestamptz not null default now(),
  sent_at timestamptz,
  provider_id text,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ft_change_dispatch_booking_history on public.ft_change_dispatches(booking_id,created_at desc);

create table if not exists public.ft_change_draft_events(
  id bigint generated always as identity primary key,
  draft_id uuid not null references public.ft_change_drafts(id),
  booking_id uuid not null references public.bookings(id),
  actor text not null,
  event text not null,
  revision integer not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ft_change_draft_event_history on public.ft_change_draft_events(draft_id,created_at,id);

create or replace function public.ft_audit_change_draft() returns trigger
language plpgsql set search_path='' as $$
declare kind text;
begin
  if tg_op='INSERT' then
    kind:='draft_created';
  elsif new.state<>old.state then
    kind:=case new.state when 'sent' then 'email_submitted'
      when 'failed' then 'submission_failed'
      when 'uncertain' then 'delivery_uncertain'
      when 'sending' then 'submission_attempted'
      when 'archived' then 'draft_archived' else 'draft_updated' end;
  else
    kind:='draft_saved';
  end if;
  insert into public.ft_change_draft_events(draft_id,booking_id,actor,event,revision,details)
  values(new.id,new.booking_id,new.actor,kind,new.revision,
    jsonb_build_object('step',new.workflow_step,'state',new.state,
      'itinerary_changed',case when tg_op='UPDATE' then
        coalesce(new.snapshot->'x'->'commands','{}'::jsonb) is distinct from coalesce(old.snapshot->'x'->'commands','{}'::jsonb)
        else false end,
      'charges_changed',case when tg_op='UPDATE' then
        (new.snapshot->'x'->'amount') is distinct from (old.snapshot->'x'->'amount') or
        (new.snapshot->'x'->'penalty') is distinct from (old.snapshot->'x'->'penalty') or
        (new.snapshot->'x'->'agency') is distinct from (old.snapshot->'x'->'agency')
        else false end,
      'email_changed',case when tg_op='UPDATE' then
        (new.snapshot->'x'->'subject') is distinct from (old.snapshot->'x'->'subject') or
        (new.snapshot->'x'->'intro') is distinct from (old.snapshot->'x'->'intro') or
        (new.snapshot->'x'->'terms') is distinct from (old.snapshot->'x'->'terms') or
        (new.snapshot->'x'->'note') is distinct from (old.snapshot->'x'->'note')
        else false end));
  return new;
end $$;
drop trigger if exists ft_change_draft_audit on public.ft_change_drafts;
create trigger ft_change_draft_audit after insert or update on public.ft_change_drafts
  for each row execute function public.ft_audit_change_draft();

-- One transaction locks the draft, creates exactly one underlying authorization
-- request, and stores the exact immutable provider payload for safe retry.
create or replace function public.ft_claim_change_dispatch(
  p_draft_id uuid, p_booking_id uuid, p_expected_revision integer,
  p_source_signature text, p_fingerprint text, p_quote jsonb,
  p_recipient text, p_actor text, p_expires_at timestamptz,
  p_token_hash text, p_email_payload jsonb
) returns jsonb language plpgsql set search_path='' as $$
declare d public.ft_change_drafts%rowtype; m public.ft_change_dispatches%rowtype;
        cid uuid; idem text;
begin
  select * into d from public.ft_change_drafts
  where id=p_draft_id and booking_id=p_booking_id for update;
  if not found then raise exception 'DRAFT_NOT_FOUND'; end if;
  if d.revision<>p_expected_revision then raise exception 'DRAFT_REVISION_CONFLICT'; end if;
  if d.source_signature<>p_source_signature then raise exception 'DRAFT_SOURCE_CONFLICT'; end if;
  if d.snapshot->'mail'->>'fingerprint' is distinct from p_fingerprint then
    raise exception 'DRAFT_PREVIEW_CONFLICT';
  end if;
  if d.state='archived' then raise exception 'DRAFT_ARCHIVED'; end if;
  select * into m from public.ft_change_dispatches where draft_id=d.id for update;
  if found then
    if m.state='sent' then
      return jsonb_build_object('status','sent','requestId',m.request_id,'sentAt',m.sent_at,'providerId',m.provider_id,'sendNow',false);
    end if;
    if exists(select 1 from public.ft_flight_changes fc
      where fc.id=m.request_id and fc.expires_at<=now()) then
      return jsonb_build_object('status','expired','requestId',m.request_id,'sendNow',false);
    end if;
    if m.state='sending' and m.attempted_at>now()-interval '120 seconds' then
      return jsonb_build_object('status','sending','requestId',m.request_id,'sendNow',false);
    end if;
    if m.created_at<now()-interval '23 hours' then
      update public.ft_change_dispatches set state='uncertain',updated_at=now() where id=m.id;
      update public.ft_change_drafts set state='uncertain',updated_at=now() where id=d.id;
      return jsonb_build_object('status','uncertain','requestId',m.request_id,'sendNow',false);
    end if;
    update public.ft_change_dispatches set state='sending',attempts=attempts+1,
      attempted_at=now(),updated_at=now(),error_code=null where id=m.id;
    update public.ft_change_drafts set state='sending',updated_at=now() where id=d.id;
    return jsonb_build_object('status','sending','requestId',m.request_id,'dispatchId',m.id,'email',m.email_payload,'key',m.idempotency_key,'sendNow',true);
  end if;
  if d.state not in ('draft','ready','failed') then raise exception 'DRAFT_NOT_SENDABLE'; end if;
  if p_email_payload->>'recipient' is distinct from p_recipient or p_email_payload->>'subject' is null or p_email_payload->>'html' is null
    then raise exception 'DRAFT_EMAIL_INVALID'; end if;
  insert into public.ft_flight_changes
    (booking_id,recipient,quote,actor,expires_at,token_hash)
  values (p_booking_id,p_recipient,p_quote,p_actor,p_expires_at,p_token_hash)
  returning id into cid;
  idem:='flight-change/'||d.id::text;
  insert into public.ft_change_dispatches
    (draft_id,booking_id,request_id,idempotency_key,recipient,email_payload)
  values(d.id,p_booking_id,cid,idem,p_recipient,p_email_payload)
  returning * into m;
  update public.ft_change_drafts set state='sending',request_id=cid,updated_at=now() where id=d.id;
  return jsonb_build_object('status','sending','requestId',cid,'dispatchId',m.id,'email',m.email_payload,'key',idem,'sendNow',true);
end $$;

create or replace function public.ft_finish_change_dispatch(
 p_dispatch_id uuid, p_state text, p_provider_id text default null, p_error_code text default null
) returns jsonb language plpgsql set search_path='' as $$
declare m public.ft_change_dispatches%rowtype; d public.ft_change_drafts%rowtype;
begin
  if p_state not in ('sent','failed','uncertain') then raise exception 'INVALID_DISPATCH_STATE'; end if;
  select * into m from public.ft_change_dispatches where id=p_dispatch_id for update;
  if not found then raise exception 'DISPATCH_NOT_FOUND'; end if;
  if m.state='sent' then return jsonb_build_object('status','sent','requestId',m.request_id,'sentAt',m.sent_at,'providerId',m.provider_id); end if;
  if m.state<>'sending' then raise exception 'DISPATCH_NOT_IN_PROGRESS'; end if;
  if p_state='sent' and coalesce(p_provider_id,'')='' then raise exception 'PROVIDER_ID_REQUIRED'; end if;
  update public.ft_change_dispatches
     set state=p_state,provider_id=case when p_state='sent' then p_provider_id else provider_id end,
         error_code=case when p_state='sent' then null else left(coalesce(p_error_code,'UNKNOWN'),100) end,
         sent_at=case when p_state='sent' then now() else sent_at end,updated_at=now()
   where id=m.id returning * into m;
  update public.ft_change_drafts set state=p_state,updated_at=now() where id=m.draft_id returning * into d;
  if p_state='sent' then
    insert into public.ft_change_activity(change_id,kind,actor,reference)
    values(m.request_id,'sent',d.actor,p_provider_id||' · SHA-256 '||encode(sha256(convert_to(m.email_payload->>'html','UTF8')),'hex'));
  end if;
  return jsonb_build_object('status',m.state,'requestId',m.request_id,'sentAt',m.sent_at,'providerId',m.provider_id);
end $$;

alter table public.ft_change_drafts enable row level security;
alter table public.ft_change_dispatches enable row level security;
alter table public.ft_change_draft_events enable row level security;
revoke all on public.ft_change_drafts,public.ft_change_dispatches,public.ft_change_draft_events from public,anon,authenticated,service_role;
grant select,insert,update on public.ft_change_drafts to service_role;
grant select,insert,update on public.ft_change_dispatches to service_role;
grant select,insert on public.ft_change_draft_events to service_role;
revoke all on function public.ft_claim_change_dispatch(uuid,uuid,integer,text,text,jsonb,text,text,timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.ft_claim_change_dispatch(uuid,uuid,integer,text,text,jsonb,text,text,timestamptz,text,jsonb) to service_role;
revoke all on function public.ft_finish_change_dispatch(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.ft_finish_change_dispatch(uuid,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
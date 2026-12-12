-- ALLOW_DESTRUCTIVE_MIGRATION: Replace kind check with expanded check, without removing data.
begin;
alter table public.customer_service_emails add constraint customer_service_emails_kind_v3_check check(kind in ('feedback','refund','manual','announcement'));
alter table public.customer_service_emails drop constraint customer_service_emails_kind_v2_check;
create table public.announcement_preferences (
 email text primary key check(email=lower(trim(email)) and length(email)<=254),
 marketing_consent_at timestamptz,
 consent_evidence text,
 consent_actor text,
 opted_out_at timestamptz,
 unsubscribe_token uuid not null unique default gen_random_uuid(),
 created_at timestamptz not null default now(),
 check(marketing_consent_at is null or length(trim(coalesce(consent_evidence,'')))>=10)
);
create table public.announcement_campaigns (
 id uuid primary key,
 title text not null check(length(title) between 1 and 120),
 kind text not null check(kind in ('support','promotion','operational')),
 audience text not null check(audience in ('previous','ticketed','all_crm')),
 subject text not null check(length(subject) between 1 and 200),
 body text not null check(length(body) between 1 and 12000),
 postal_address text,
 actor text not null,
 status text not null default 'draft' check(status in ('draft','queued','paused','cancelled')),
 created_at timestamptz not null default now(),
 activated_at timestamptz,
 check(kind<>'promotion' or length(trim(coalesce(postal_address,'')))>=12)
);
create table public.announcement_recipients (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.announcement_campaigns(id),
 email text not null,
 status text not null default 'pending' check(status in ('pending','processing','accepted','failed','uncertain','skipped')),
 claimed_at timestamptz,
 finished_at timestamptz,
 last_error text,
 unique(campaign_id,email)
);
create index announcement_recipients_queue_idx on public.announcement_recipients(campaign_id,status,id);
alter table public.announcement_preferences enable row level security;
alter table public.announcement_campaigns enable row level security;
alter table public.announcement_recipients enable row level security;
revoke all on public.announcement_preferences,public.announcement_campaigns,public.announcement_recipients from public,anon,authenticated;
grant select,insert,update on public.announcement_preferences,public.announcement_campaigns,public.announcement_recipients to service_role;
create view public.ft_announcement_suppressed with (security_invoker=true) as
 select lower(trim(recipient)) as email from public.customer_service_email_activity where status in ('bounced','complained','suppressed')
 union select lower(trim(recipient)) from public.independent_ticket_activity where provider_status in ('bounced','complained','suppressed')
 union select lower(trim(recipient_email)) from public.travel_reminder_attempts where delivery_status in ('bounced','complained','suppressed')
 union select lower(trim(recipient)) from public.email_deliveries where lower(status) in ('bounced','complained','suppressed')
 union select email from public.announcement_preferences where opted_out_at is not null;
create view public.ft_announcement_audience with (security_invoker=true) as
 select lower(trim(email)) as email,'ticketed'::text as source from public.bookings where deleted_at is null and upper(status) in ('TICKETED','DONE','CONFIRMED')
 union select lower(trim(email)), 'all_crm' from public.bookings where deleted_at is null and upper(status) not in ('DRAFT','FAILED')
 union select lower(trim(customer_email)), 'previous' from public.hotel_bookings where deleted_at is null and upper(status) in ('CONFIRMED','BOOKED','COMPLETED','DONE','TICKETED')
 union select lower(trim(recipient)), 'previous' from public.independent_ticket_activity where status='sent';
create view public.ft_announcement_recipient_status with (security_invoker=true) as
 select r.id,r.campaign_id,r.email,
 case when h.status in ('accepted','sent','delivered','engaged','delivery_delayed','bounced','complained','suppressed','failed','uncertain') then h.status
 when r.status='processing' and r.claimed_at<now()-interval '2 minutes' then 'uncertain'
 else r.status end as status,
 h.id as history_id,h.provider_id,h.open_count,h.delivered_at,r.claimed_at,r.finished_at,coalesce(h.last_error,r.last_error) as last_error
 from public.announcement_recipients r left join public.customer_service_emails e on e.idempotency_key='ft-announcement-'||r.id::text
 left join public.customer_service_email_activity h on h.id=e.id;
revoke all on public.ft_announcement_suppressed,public.ft_announcement_audience,public.ft_announcement_recipient_status from public,anon,authenticated;
grant select on public.ft_announcement_suppressed,public.ft_announcement_audience,public.ft_announcement_recipient_status to service_role;
create function public.ft_prepare_announcement(p_id uuid,p_title text,p_kind text,p_audience text,p_subject text,p_body text,p_address text,p_actor text)
returns integer language plpgsql security invoker set search_path='' as $fn$
declare c public.announcement_campaigns%rowtype; n integer;
begin
 insert into public.announcement_campaigns(id,title,kind,audience,subject,body,postal_address,actor) values(p_id,p_title,p_kind,p_audience,p_subject,p_body,p_address,p_actor) on conflict(id) do nothing;
 select * into c from public.announcement_campaigns where id=p_id for update;
 if (c.title,c.kind,c.audience,c.subject,c.body,c.postal_address,c.actor) is distinct from (p_title,p_kind,p_audience,p_subject,p_body,p_address,p_actor) then raise exception 'Request already used for another campaign'; end if;
 if not exists(select 1 from public.announcement_recipients where campaign_id=p_id) and c.status='draft' then
  insert into public.announcement_recipients(campaign_id,email)
  select distinct p_id,a.email from public.ft_announcement_audience a
  where (a.source=p_audience or (p_audience='previous' and a.source='ticketed'))
  and length(a.email)<=254 and a.email ~ '^[^[:space:]@<>,;]+@[^[:space:]@<>,;]+\.[^[:space:]@<>,;]+$'
  and not exists(select 1 from public.ft_announcement_suppressed s where s.email=a.email)
  and (p_kind<>'promotion' or exists(select 1 from public.announcement_preferences p where p.email=a.email and p.marketing_consent_at is not null and p.opted_out_at is null));
 end if;
 select count(*) into n from public.announcement_recipients where campaign_id=p_id;
 if n=0 then raise exception 'No eligible recipients'; end if;
 if n>5000 then raise exception 'Audience exceeds 5000; choose a narrower audience'; end if;
 return n;
end $fn$;
create function public.ft_activate_announcement(p_id uuid,p_count integer)
returns boolean language plpgsql security invoker set search_path='' as $fn$
declare c public.announcement_campaigns%rowtype;
begin
 select * into c from public.announcement_campaigns where id=p_id for update;
 if not found or c.status not in ('draft','queued') then return false; end if;
 if p_count<=0 or p_count<>(select count(*) from public.announcement_recipients where campaign_id=p_id) then return false; end if;
 if c.status='draft' then update public.announcement_campaigns set status='queued',activated_at=now() where id=p_id; end if;
 return true;
end $fn$;
create function public.ft_claim_announcement_recipient(p_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare c public.announcement_campaigns%rowtype; r public.announcement_recipients%rowtype; token uuid;
begin
 select * into c from public.announcement_campaigns where id=p_id for update;
 if not found or c.status<>'queued' then return null; end if;
 update public.announcement_recipients set status='uncertain',finished_at=now(),last_error='Previous submission needs reconciliation' where campaign_id=p_id and status='processing' and claimed_at<now()-interval '2 minutes';
 if exists(select 1 from public.announcement_recipients where campaign_id=p_id and status='processing') then return null; end if;
 update public.announcement_recipients a set status='skipped',finished_at=now(),last_error='Recipient no longer eligible' where a.campaign_id=p_id and a.status='pending' and
 (exists(select 1 from public.ft_announcement_suppressed s where s.email=a.email) or (c.kind='promotion' and not exists(select 1 from public.announcement_preferences p where p.email=a.email and p.marketing_consent_at is not null and p.opted_out_at is null)));
 select * into r from public.announcement_recipients where campaign_id=p_id and status='pending' order by id limit 1 for update skip locked;
 if not found then return null; end if;
 insert into public.announcement_preferences(email) values(r.email) on conflict(email) do nothing;
 select unsubscribe_token into token from public.announcement_preferences where email=r.email;
 update public.announcement_recipients set status='processing',claimed_at=now() where id=r.id;
 return jsonb_build_object('id',r.id,'email',r.email,'token',token,'campaign',to_jsonb(c));
end $fn$;
revoke all on function public.ft_prepare_announcement(uuid,text,text,text,text,text,text,text),public.ft_activate_announcement(uuid,integer),public.ft_claim_announcement_recipient(uuid) from public,anon,authenticated;
grant execute on function public.ft_prepare_announcement(uuid,text,text,text,text,text,text,text),public.ft_activate_announcement(uuid,integer),public.ft_claim_announcement_recipient(uuid) to service_role;
commit;

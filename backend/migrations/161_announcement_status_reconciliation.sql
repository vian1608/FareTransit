begin;
create table public.announcement_status_checks (
 email_id uuid primary key references public.customer_service_emails(id) on delete cascade,
 checked_at timestamptz not null default now(),
 outcome text not null default 'checking' check(outcome in ('checking','observed','unavailable'))
);
alter table public.announcement_status_checks enable row level security;
revoke all on public.announcement_status_checks from public,anon,authenticated;
grant select,insert,update on public.announcement_status_checks to service_role;
create function public.ft_claim_announcement_status_checks(p_campaign uuid default null,p_limit integer default 4)
returns table(email_id uuid,provider_id text)
language plpgsql security invoker set search_path='' as $fn$
begin
 -- Serialize the short database claim, not network requests. Different browser sessions cannot claim the same email.
 perform pg_advisory_xact_lock(hashtextextended('announcement-status-check',0));
 return query
 with candidates as (
  select e.id,e.provider_id from public.customer_service_emails e
  join public.announcement_recipients r on e.idempotency_key='ft-announcement-'||r.id::text
  join public.customer_service_email_activity a on a.id=e.id
  left join public.announcement_status_checks s on s.email_id=e.id
  where e.kind='announcement' and e.provider_id is not null and e.status='accepted'
    and (p_campaign is null or r.campaign_id=p_campaign)
    and e.created_at>now()-interval '30 days'
    and a.status in ('accepted','sent','engaged','delivery_delayed')
    and (s.checked_at is null or s.checked_at<now()-interval '2 minutes')
  order by s.checked_at asc nulls first,e.id limit greatest(1,least(4,coalesce(p_limit,4)))
 ), claimed as (
  insert into public.announcement_status_checks(email_id,checked_at,outcome)
  select id,now(),'checking' from candidates
  on conflict on constraint announcement_status_checks_pkey do update set checked_at=excluded.checked_at,outcome='checking'
  returning announcement_status_checks.email_id
 )
 select c.id,c.provider_id from candidates c join claimed x on x.email_id=c.id;
end;
$fn$;
revoke all on function public.ft_claim_announcement_status_checks(uuid,integer) from public,anon,authenticated;
grant execute on function public.ft_claim_announcement_status_checks(uuid,integer) to service_role;
commit;

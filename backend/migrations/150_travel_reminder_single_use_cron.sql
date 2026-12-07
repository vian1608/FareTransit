-- Replace reusable HTTP credentials with a one-time, narrowly scoped scheduled tick.
begin;
create table public.travel_reminder_worker_runs(
 id uuid primary key default gen_random_uuid(), token_hash text not null unique,
 scheduled_at timestamptz not null default now(),expires_at timestamptz not null,
 claimed_at timestamptz,completed_at timestamptz,status text not null default 'queued'
 check(status in ('queued','running','completed','failed')),summary jsonb
);
alter table public.travel_reminder_worker_runs enable row level security;
revoke all on public.travel_reminder_worker_runs from public,anon,authenticated;
grant select,insert,update,delete on public.travel_reminder_worker_runs to service_role;
create function public.ft_enqueue_travel_reminder_tick() returns bigint
language plpgsql security invoker set search_path=public,extensions as $$
declare token text; request_id bigint;
begin
 -- The HTTP queue may be readable by database login roles. Only transmit a
 -- one-time token for an already-authorized scheduled tick, never a reusable
 -- service credential. A replay can neither create a tick nor change its work.
 delete from public.travel_reminder_worker_runs where scheduled_at<now()-interval '30 days';
 if exists(select 1 from public.travel_reminder_worker_runs where status='running' and claimed_at>now()-interval '5 minutes') then return null; end if;
 token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into public.travel_reminder_worker_runs(token_hash,expires_at) values(encode(sha256(convert_to(token,'UTF8')),'hex'),now()+interval '3 minutes');
 select net.http_post(url:='https://www.faretransit.com/api/internal/travel-reminders/run',headers:='{"Content-Type":"application/json"}'::jsonb,
 body:=jsonb_build_object('tick',token),timeout_milliseconds:=120000) into request_id;
 return request_id;
end $$;
create function public.ft_claim_travel_reminder_tick(p_token text) returns uuid
language plpgsql security invoker set search_path=public as $$
declare run_id uuid;
begin
 if p_token !~ '^[0-9a-f]{64}$' then return null; end if;
 -- Serialize claims across all ticks, including overlapping cron invocations.
 perform pg_advisory_xact_lock(hashtextextended('ft-travel-reminder-worker',0));
 if exists(select 1 from public.travel_reminder_worker_runs where status='running' and claimed_at>now()-interval '5 minutes') then return null; end if;
 update public.travel_reminder_worker_runs set status='failed',completed_at=now(),summary='{"error":"Worker lease expired"}'::jsonb
 where status='running' and claimed_at<=now()-interval '5 minutes';
 update public.travel_reminder_worker_runs set claimed_at=now(),status='running'
 where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex') and status='queued' and claimed_at is null and expires_at>now()
 returning id into run_id;
 return run_id;
end $$;
revoke execute on function public.ft_enqueue_travel_reminder_tick(),public.ft_claim_travel_reminder_tick(text) from public,anon,authenticated;
grant execute on function public.ft_enqueue_travel_reminder_tick(),public.ft_claim_travel_reminder_tick(text) to service_role;
select cron.alter_job(job_id:=(select jobid from cron.job where jobname='travel-reminders-quarter-hour'),command:='select public.ft_enqueue_travel_reminder_tick();',active:=false);
commit;
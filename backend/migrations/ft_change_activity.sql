-- Append-only supplementary evidence for changes, including closed requests.
create table public.ft_change_activity (
 id uuid primary key default gen_random_uuid(),
 change_id uuid not null references public.ft_flight_changes(id),
 created_at timestamptz not null default now(),
 actor text not null,
 kind text not null check (kind in ('sent','remittance','reissue_failed','cancellation','dispute','unauthorized','communication','resolution')),
 reference text not null check(length(reference) between 1 and 180),
 unique(change_id,kind,reference)
);
alter table public.ft_change_activity enable row level security;
revoke all on public.ft_change_activity from public,anon,authenticated,service_role;
grant select,insert(change_id,actor,kind,reference) on public.ft_change_activity to service_role;
notify pgrst,'reload schema';

-- Sandbox analytics only. Never creates an order or a payment.
create table if not exists public.kayak_car_activity (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  event jsonb not null check (event->>'action' in ('search','click'))
);
alter table public.kayak_car_activity enable row level security;
revoke all on public.kayak_car_activity from anon, authenticated;
grant insert, delete, select on public.kayak_car_activity to service_role;
create index if not exists kayak_activity_age on public.kayak_car_activity(created_at);

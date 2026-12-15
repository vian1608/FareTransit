-- 166: Per-attempt first-party booking email-open tracking (service-role only).
-- Run before deploying the tracking UI. Existing email delivery flows remain usable if absent.
begin;
create table if not exists public.booking_email_open_tracking (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  email_type text not null check (email_type in ('booking_request','authorization','final_ticket')),
  recipient text not null check (length(recipient) <= 254),
  tracking_token uuid not null unique default gen_random_uuid(),
  provider_message_id text unique,
  status text not null default 'pending' check(status in ('pending','sent','failed')),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  delivered_at timestamptz,
  first_open_at timestamptz,
  last_open_at timestamptz,
  open_count integer not null default 0 check(open_count >= 0),
  last_delivery_event text
);
create index if not exists booking_email_open_tracking_by_booking on public.booking_email_open_tracking(booking_id,email_type,created_at desc);
alter table public.booking_email_open_tracking enable row level security;
revoke all on public.booking_email_open_tracking from public,anon,authenticated;
grant select,insert,update,delete on public.booking_email_open_tracking to service_role;

create table if not exists public.booking_email_open_provider_events (
  event_id text primary key check(length(event_id) <= 220),
  tracking_id uuid not null references public.booking_email_open_tracking(id) on delete cascade,
  kind text not null,
  occurred_at timestamptz not null
);
alter table public.booking_email_open_provider_events enable row level security;
revoke all on public.booking_email_open_provider_events from public,anon,authenticated;
grant select,insert on public.booking_email_open_provider_events to service_role;

-- No IP address, user agent, device details, or tracking tokens in the admin response.
create or replace function public.ft_record_booking_email_open(p_token uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_id uuid;
begin
  update public.booking_email_open_tracking
  set first_open_at=coalesce(first_open_at,now()),
      last_open_at=now(),
      open_count=open_count+1
  where tracking_token=p_token and status='sent'
    and (last_open_at is null or last_open_at < now()-interval '60 seconds')
  returning id into v_id;
  return v_id is not null;
end $$;
revoke all on function public.ft_record_booking_email_open(uuid) from public,anon,authenticated;
grant execute on function public.ft_record_booking_email_open(uuid) to service_role;

create or replace function public.ft_record_booking_email_provider_event(
  p_event_id text,p_provider_id text,p_delivery uuid,p_recipient text,p_kind text,p_time timestamptz
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_inserted text;
begin
  if p_kind not in ('sent','delivered','opened','delivery_delayed','bounced','failed','complained','suppressed','clicked') then return false; end if;
  select id into v_id from public.booking_email_open_tracking
    where provider_message_id=p_provider_id
      and lower(recipient)=lower(p_recipient)
    limit 1;
  if v_id is null then return false; end if;
  insert into public.booking_email_open_provider_events(event_id,tracking_id,kind,occurred_at)
    values(p_event_id,v_id,p_kind,p_time)
    on conflict(event_id) do nothing returning event_id into v_inserted;
  if v_inserted is null then return true; end if;
  update public.booking_email_open_tracking
    set delivered_at=case when p_kind='delivered' then coalesce(delivered_at,p_time) else delivered_at end,
        first_open_at=case when p_kind='opened' then coalesce(first_open_at,p_time) else first_open_at end,
        last_open_at=case when p_kind='opened' then greatest(coalesce(last_open_at,p_time),p_time) else last_open_at end,
        open_count=case when p_kind='opened' then open_count+1 else open_count end,
        last_delivery_event=p_kind
    where id=v_id;
  return true;
end $$;
revoke all on function public.ft_record_booking_email_provider_event(text,text,uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.ft_record_booking_email_provider_event(text,text,uuid,text,text,timestamptz) to service_role;
commit;

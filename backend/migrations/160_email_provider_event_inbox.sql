begin;
create table public.email_provider_event_inbox (
 event_id text primary key,provider_id text not null,kind text not null,
 occurred_at timestamptz not null,received_at timestamptz not null default now(),
 processed_at timestamptz
);
create index email_provider_event_inbox_provider_idx on public.email_provider_event_inbox(provider_id) where processed_at is null;
alter table public.email_provider_event_inbox enable row level security;
revoke all on public.email_provider_event_inbox from public,anon,authenticated;
grant select,insert,update on public.email_provider_event_inbox to service_role;
create function public.ft_replay_reminder_events(p_provider_id text) returns integer
language plpgsql security invoker set search_path='' as $fn$
declare e public.email_provider_event_inbox%rowtype; n integer:=0;
begin
 for e in select * from public.email_provider_event_inbox where provider_id=p_provider_id and processed_at is null order by occurred_at,event_id for update skip locked loop
  if public.ft_record_travel_reminder_event(e.provider_id,e.kind,e.occurred_at,e.event_id) then
   update public.email_provider_event_inbox set processed_at=now() where event_id=e.event_id;n:=n+1;
  end if;
 end loop;
 return n;
end $fn$;
revoke all on function public.ft_replay_reminder_events(text) from public,anon,authenticated;
grant execute on function public.ft_replay_reminder_events(text) to service_role;
commit;

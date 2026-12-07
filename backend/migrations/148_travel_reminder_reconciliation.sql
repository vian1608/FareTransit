begin;
alter table public.travel_journeys add column resume_at timestamptz, add column cancelled_by_admin boolean not null default false, add column opted_out boolean not null default false;
alter table public.travel_reminder_attempts add column delivery_status text, add column open_count integer not null default 0, add column delivered_at timestamptz, add column last_event_at timestamptz;
create table public.travel_reminder_events (
 event_id text primary key,attempt_id uuid not null references public.travel_reminder_attempts(id),kind text not null,occurred_at timestamptz not null
);
alter table public.travel_reminder_events enable row level security;
revoke all on public.travel_reminder_events from public,anon,authenticated;
grant select,insert,update,delete on public.travel_reminder_events to service_role;
-- Source reconciliation preserves user preferences and terminal delivery records.
create function public.ft_reconcile_travel_journey(p_record jsonb,p_plan jsonb) returns uuid
language plpgsql security invoker set search_path=public as $$
declare j public.travel_journeys; r public.travel_reminders; item jsonb; input public.travel_journeys; jid uuid; 
begin
 input:=jsonb_populate_record(null::public.travel_journeys,p_record);
 perform pg_advisory_xact_lock(hashtextextended(input.source_type||':'||input.source_id::text,0));
 select * into j from public.travel_journeys where source_type=input.source_type and source_id=input.source_id for update;
 if not found then
 insert into public.travel_journeys(source_type,source_id,reference,customer_name,customer_email,customer_phone,route,departure_date,departure_at,departure_timezone,departure_time,return_date,passenger_count,airline,pnr,identity_key,eligible_at,last_communication_at,source_revision,source_status,status,issue)
 values(input.source_type,input.source_id,input.reference,input.customer_name,input.customer_email,input.customer_phone,input.route,input.departure_date,input.departure_at,input.departure_timezone,input.departure_time,input.return_date,input.passenger_count,input.airline,input.pnr,input.identity_key,input.eligible_at,input.last_communication_at,input.source_revision,input.source_status,input.status,input.issue) returning * into j;
 else
 update public.travel_journeys set reference=input.reference,customer_name=input.customer_name,customer_email=input.customer_email,customer_phone=input.customer_phone,route=input.route,departure_date=input.departure_date,departure_at=input.departure_at,departure_timezone=input.departure_timezone,departure_time=input.departure_time,return_date=input.return_date,passenger_count=input.passenger_count,airline=input.airline,pnr=input.pnr,identity_key=input.identity_key,eligible_at=input.eligible_at,last_communication_at=input.last_communication_at,source_revision=input.source_revision,source_status=input.source_status,status=case when j.cancelled_by_admin then 'cancelled' else input.status end,issue=input.issue,updated_at=now()
 where id=j.id returning * into j;
 end if;
 jid:=j.id;
 insert into public.travel_journey_sources(source_type,source_id,journey_id,source_revision)
 values(j.source_type,j.source_id,jid,j.source_revision)
 on conflict(source_type,source_id) do update set source_revision=excluded.source_revision,updated_at=now();
 -- Retain prior schedules for audit but never dispatch obsolete departure versions.
 update public.travel_reminders set status='skipped',skip_reason='Departure changed',updated_at=now()
 where journey_id=jid and departure_identity<>coalesce(to_char(j.departure_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),j.departure_date,'unknown') and status in ('scheduled','queued','excluded');
 for item in select value from jsonb_array_elements(p_plan) loop
   r:=jsonb_populate_record(null::public.travel_reminders,item);
   if j.excluded or j.opted_out then r.status:='excluded';r.skip_reason:='Journey excluded or opted out';
   elsif j.status<>'active' then r.status:='skipped';r.skip_reason:=coalesce(j.issue,'Journey '||j.status);
   elsif j.resume_at is not null and r.scheduled_at<j.resume_at then r.status:='skipped';r.skip_reason:='Milestone passed during exclusion';
   elsif exists(select 1 from public.travel_reminders x where x.journey_id=jid and x.milestone=r.milestone and x.departure_identity<>r.departure_identity and x.status in ('accepted','uncertain','processing')) then r.status:='skipped';r.skip_reason:='Previous departure version already sent or unresolved';
   end if;
   insert into public.travel_reminders(journey_id,departure_identity,milestone,scheduled_at,status,skip_reason)
   values(jid,r.departure_identity,r.milestone,r.scheduled_at,r.status,r.skip_reason)
   on conflict(journey_id,departure_identity,milestone) do update set scheduled_at=excluded.scheduled_at,status=excluded.status,skip_reason=excluded.skip_reason,updated_at=now()
   where travel_reminders.status in ('scheduled','skipped','excluded');
 end loop;
 return jid;
end $$;
revoke execute on function public.ft_reconcile_travel_journey(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.ft_reconcile_travel_journey(jsonb,jsonb) to service_role;
create function public.ft_set_travel_preference(p_id uuid,p_action text,p_actor text,p_reason text default null) returns boolean
language plpgsql security invoker set search_path=public as $$
begin
 if p_action not in ('exclude','restore','cancel','opt_out') then raise exception 'Invalid preference'; end if;
 update public.travel_journeys set
 excluded=case when p_action in ('exclude','opt_out','cancel') then true when p_action='restore' then false else excluded end,
 opted_out=case when p_action='opt_out' then true else opted_out end,
 cancelled_by_admin=case when p_action='cancel' then true else cancelled_by_admin end,
 status=case when p_action='cancel' then 'cancelled' else status end,
 exclusion_reason=left(coalesce(p_reason,p_action),500),excluded_by=p_actor,excluded_at=case when p_action<>'restore' then now() else excluded_at end,
 resume_at=case when p_action='restore' then now() else resume_at end,updated_at=now()
 where id=p_id and (p_action<>'restore' or (not opted_out and not cancelled_by_admin));
 if not found then return false; end if;
 if p_action<>'restore' then update public.travel_reminders set status='excluded',skip_reason=p_action,updated_at=now() where journey_id=p_id and status in ('scheduled','queued'); end if;
 return true;
end $$;
revoke execute on function public.ft_set_travel_preference(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.ft_set_travel_preference(uuid,text,text,text) to service_role;
-- Provider webhook reconciliation, only for known Resend message IDs.
create function public.ft_record_travel_reminder_event(p_provider_id text,p_kind text,p_occurred_at timestamptz,p_event_id text) returns boolean
language plpgsql security invoker set search_path=public as $$
declare aid uuid; inserted integer;
begin
 select id into aid from public.travel_reminder_attempts where provider_message_id=p_provider_id;
 if aid is null then return false; end if;
 insert into public.travel_reminder_events(event_id,attempt_id,kind,occurred_at) values(p_event_id,aid,p_kind,p_occurred_at) on conflict do nothing;
 get diagnostics inserted=row_count;
 if inserted=0 then return true; end if;
 update public.travel_reminder_attempts set
 open_count=open_count+case when p_kind='opened' then 1 else 0 end,
 delivered_at=case when p_kind='delivered' then coalesce(delivered_at,p_occurred_at) else delivered_at end,
 delivery_status=case when p_kind not in ('opened','clicked') and (last_event_at is null or p_occurred_at>=last_event_at) then p_kind else delivery_status end,
 last_event_at=case when p_kind not in ('opened','clicked') then greatest(last_event_at,p_occurred_at) else last_event_at end
 where id=aid;
 return true;
end $$;
revoke execute on function public.ft_record_travel_reminder_event(text,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.ft_record_travel_reminder_event(text,text,timestamptz,text) to service_role;
commit;
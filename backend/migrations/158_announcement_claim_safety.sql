begin;
create or replace function public.ft_claim_announcement_recipient(p_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare c public.announcement_campaigns%rowtype; r public.announcement_recipients%rowtype; token uuid;
begin
 select * into c from public.announcement_campaigns where id=p_id for update;
 if not found or c.status<>'queued' then return null; end if;
 update public.announcement_recipients set status='uncertain',finished_at=now(),last_error='Previous submission needs reconciliation' where campaign_id=p_id and status='processing' and claimed_at<now()-interval '2 minutes';
 if exists(select 1 from public.announcement_recipients where campaign_id=p_id and status='processing') then return null; end if;
 update public.announcement_recipients a set status='skipped',finished_at=now(),last_error='Recipient no longer eligible' where a.campaign_id=p_id and a.status='pending' and
 (exists(select 1 from public.announcement_preferences p where p.email=a.email and p.opted_out_at is not null) or exists(select 1 from public.ft_announcement_suppressed s where s.email=a.email) or exists(select 1 from public.ft_announcement_recipient_status prior where prior.email=a.email and prior.campaign_id<>p_id and prior.status in ('processing','uncertain')) or (c.kind='promotion' and not exists(select 1 from public.announcement_preferences p where p.email=a.email and p.marketing_consent_at is not null and p.opted_out_at is null)));
 select * into r from public.announcement_recipients where campaign_id=p_id and status='pending' order by id limit 1 for update skip locked;
 if not found then return null; end if;
 insert into public.announcement_preferences(email) values(r.email) on conflict(email) do nothing;
 select unsubscribe_token into token from public.announcement_preferences where email=r.email and opted_out_at is null;
 if token is null then update public.announcement_recipients set status='skipped',finished_at=now(),last_error='Recipient opted out' where id=r.id; return null; end if;
 update public.announcement_recipients set status='processing',claimed_at=now() where id=r.id;
 return jsonb_build_object('id',r.id,'email',r.email,'token',token,'campaign',to_jsonb(c));
end $fn$;

commit;

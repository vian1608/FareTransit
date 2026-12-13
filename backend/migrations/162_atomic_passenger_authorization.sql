begin;
alter table public.bookings add column if not exists authorized_at timestamptz;

-- One transaction for consent, evidence, booking state and audit. Callable only by backend service role.
create or replace function public.ft_commit_passenger_authorization(p_token text, p_snapshot jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 b public.bookings%rowtype;
 a public.passenger_authorizations%rowtype;
 s jsonb;
 accepted boolean;
 stamp timestamptz;
 old_status text;
 old_auth text;
 evidence_exists boolean;
begin
 select * into b from public.bookings where id=(select booking_id from public.passenger_authorizations where token=p_token) for update;
 if not found then raise exception 'AUTHORIZATION_NOT_FOUND'; end if;
 select * into a from public.passenger_authorizations where token=p_token and booking_id=b.id for update;
 if not found then raise exception 'AUTHORIZATION_NOT_FOUND'; end if;
 if b.authorization_token is distinct from p_token or a.authorization_revision is distinct from b.booking_revision or b.authorization_status='REAUTHORIZATION_REQUIRED' or b.status in ('CANCELLED','FAILED') then raise exception 'AUTHORIZATION_SUPERSEDED'; end if;
 if lower(a.status) in ('superseded','reauthorization_required') then raise exception 'AUTHORIZATION_SUPERSEDED'; end if;
 if lower(a.status)='revoked' then raise exception 'AUTHORIZATION_REVOKED'; end if;
 if lower(a.status)='declined' then raise exception 'AUTHORIZATION_DECLINED'; end if;
 accepted := coalesce(lower(a.status) in ('accepted','authorized') and a.authorization_status='AUTHORIZED' and a.consumed_at is not null,false);
 if not accepted then
  if a.consumed_at is not null or coalesce(lower(a.status),'') not in ('pending','awaiting_authorization') then raise exception 'AUTHORIZATION_INVALID_STATE'; end if;
  if coalesce(a.expires_at,a.authorization_expires_at,'-infinity'::timestamptz)<=now() then raise exception 'AUTHORIZATION_EXPIRED'; end if;
  s:=p_snapshot;
  if s is null then raise exception 'AUTHORIZATION_CONSENT_REQUIRED'; end if;
  stamp:=(s->>'accepted_at')::timestamptz;
 else
  -- Retry/recovery uses only already-stored evidence, never a new consent text or time.
  s:=a.authorization_snapshot;
  stamp:=a.consumed_at;
 end if;
 if s is null or stamp is null or a.request_snapshot_hash is null
   or s->>'booking_id' is distinct from b.id::text
   or (s->>'booking_revision')::integer is distinct from b.booking_revision
   or s->>'request_snapshot_hash' is distinct from a.request_snapshot_hash
   or (s->>'authorized_amount')::numeric is distinct from a.authorized_amount
   or s->>'currency' is distinct from a.currency
   or nullif(s->>'consent_text','') is null
   or coalesce(s->>'consent_hash','') !~ '^[a-f0-9]{64}$'
   or (s->>'accepted_at')::timestamptz is distinct from stamp
   or (accepted and s->>'consent_hash' is distinct from a.authorization_text_hash)
 then raise exception 'AUTHORIZATION_EVIDENCE_MISMATCH'; end if;
 -- Refuse conflicting evidence rather than rewriting any immutable record.
 if exists(select 1 from public.authorization_snapshots e where e.booking_id=b.id and e.booking_revision=b.booking_revision and (e.token is distinct from p_token or e.request_snapshot_hash is distinct from a.request_snapshot_hash or e.consent_hash is distinct from s->>'consent_hash')) then raise exception 'AUTHORIZATION_EVIDENCE_CONFLICT'; end if;
 select exists(select 1 from public.authorization_snapshots e where e.booking_id=b.id and e.booking_revision=b.booking_revision and e.token=p_token and e.request_snapshot_hash=a.request_snapshot_hash and e.consent_hash=s->>'consent_hash') into evidence_exists;
 old_status:=b.status; old_auth:=b.authorization_status;
 if not accepted then
  update public.passenger_authorizations set status='accepted',authorization_status='AUTHORIZED',consumed_at=stamp,authorized_at=stamp,ip_address=s->>'client_ip',authorized_ip=nullif(s->>'client_ip','')::inet,user_agent=s->>'user_agent',authorized_user_agent=s->>'user_agent',authorization_text_version=s->>'consent_version',authorization_text_hash=s->>'consent_hash',authorization_snapshot=s,updated_at=stamp where id=a.id;
 end if;
 if not evidence_exists then
  insert into public.authorization_snapshots(booking_id,confirmation_code,passenger_name,customer_email,token,snapshot_data,itinerary_snapshot,authorized_amount,currency,payment_splits,consent_text,consent_version,consent_hash,client_ip,user_agent,accepted_at,booking_revision,request_snapshot_hash,created_at)
  values(b.id,b.confirmation_code,s->>'passenger_name',s->>'customer_email',p_token,s,s->'itinerary_snapshot',a.authorized_amount,a.currency,s->'payment_splits',s->>'consent_text',s->>'consent_version',s->>'consent_hash',s->>'client_ip',s->>'user_agent',stamp,b.booking_revision,a.request_snapshot_hash,stamp);
 end if;
 update public.bookings set authorization_status='AUTHORIZED',authorized_at=stamp,status=case when status in ('DRAFT','PENDING','AWAITING_AUTHORIZATION','REAUTHORIZATION_REQUIRED') then 'AUTHORIZED' else status end where id=b.id;
 if not accepted or not evidence_exists or old_auth is distinct from 'AUTHORIZED' then
  insert into public.audit_logs(booking_id,action,old_value,new_value,actor,ip_address,metadata,created_at)
  values(b.id,case when accepted then 'AUTHORIZATION_RECONCILED' else 'AUTHORIZATION_COMPLETED' end,jsonb_build_object('status',old_status,'authorization_status',old_auth),jsonb_build_object('authorization_status','AUTHORIZED','bookingRevision',b.booking_revision,'requestSnapshotHash',a.request_snapshot_hash,'acceptedAt',stamp),case when accepted then 'system' else 'customer' end,s->>'client_ip','{}'::jsonb,now());
 end if;
 return jsonb_build_object('success',true,'bookingId',b.id,'status','AUTHORIZED','authorizedAmount',a.authorized_amount,'currency',a.currency,'acceptedAt',stamp,'alreadyAccepted',accepted);
end;
$fn$;
revoke all on function public.ft_commit_passenger_authorization(text,jsonb) from public,anon,authenticated;
grant execute on function public.ft_commit_passenger_authorization(text,jsonb) to service_role;
-- Backfill timestamps only where current consent, booking state and durable evidence already agree.
update public.bookings b set authorized_at=a.consumed_at
from public.passenger_authorizations a
where b.authorized_at is null and b.authorization_status='AUTHORIZED'
  and a.booking_id=b.id and a.token=b.authorization_token and a.authorization_revision=b.booking_revision
  and lower(a.status)='accepted' and a.authorization_status='AUTHORIZED' and a.consumed_at is not null
  and exists (select 1 from public.authorization_snapshots e where e.booking_id=b.id and e.booking_revision=b.booking_revision and e.token=a.token and e.request_snapshot_hash=a.request_snapshot_hash and e.consent_hash=a.authorization_text_hash and e.accepted_at=a.consumed_at);
commit;

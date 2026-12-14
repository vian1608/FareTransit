begin;
-- Serialize manual issue/mark with the existing acceptance RPC's booking-first lock order.
create or replace function public.ft_prepare_manual_authorization(p_record jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 b public.bookings%rowtype;
 a public.passenger_authorizations%rowtype;
 candidate public.passenger_authorizations%rowtype;
begin
 candidate:=jsonb_populate_record(null::public.passenger_authorizations,p_record);
 select * into b from public.bookings where id=candidate.booking_id for update;
 if not found or b.deleted_at is not null or b.booking_revision is distinct from candidate.authorization_revision
 or coalesce(b.status,'') in ('','DRAFT','CANCELLED','CANCELED','FAILED','TICKETED','DONE','COMPLETED','REFUNDED','VOID','VOIDED')
 or b.authorization_status in ('AUTHORIZED','ACCEPTED')
 or exists(select 1 from public.passenger_authorizations x where x.booking_id=b.id and x.authorization_revision=b.booking_revision and lower(x.status) in ('accepted','authorized'))
 or coalesce(candidate.token,'') !~ '^fta_[A-Za-z0-9_-]{32}$'
 or candidate.request_snapshot_hash is null
 or candidate.request_snapshot->>'bookingId' is distinct from b.id::text
 or (candidate.request_snapshot->>'bookingRevision')::integer is distinct from b.booking_revision
 or lower(trim(coalesce(b.email,'')))='' or lower(trim(b.email)) is distinct from lower(trim(candidate.request_snapshot->'passenger'->>'email'))
 or candidate.expires_at is null or candidate.expires_at<=now()
 then raise exception 'AUTHORIZATION_NOT_AVAILABLE'; end if;
 -- Reuse only the current persisted pending token for this identical snapshot.
 select * into a from public.passenger_authorizations where booking_id=b.id and token=b.authorization_token and authorization_revision=b.booking_revision and lower(status)='pending' and consumed_at is null and request_snapshot_hash=candidate.request_snapshot_hash and expires_at>now()+interval '1 minute' and expires_at=b.authorization_expires_at for update;
 if found then return to_jsonb(a); end if;
 update public.passenger_authorizations set status='superseded',authorization_status='SUPERSEDED',superseded_at=now(),status_reason='A newer manual authorization request was issued.',updated_at=now() where booking_id=b.id and lower(status)='pending' and consumed_at is null;
 insert into public.passenger_authorizations(booking_id,confirmation_code,token,authorization_token,status,authorization_status,authorization_revision,request_snapshot,request_snapshot_hash,authorized_amount,booking_amount,currency,card_brand,payment_card_brand,card_last4,payment_card_last4,payment_method_label,quote_snapshot,itinerary_snapshot,policies_snapshot,authorization_text_version,expires_at,authorization_expires_at,created_at,updated_at)
 values(candidate.booking_id,candidate.confirmation_code,candidate.token,candidate.token,'pending','AWAITING_AUTHORIZATION',candidate.authorization_revision,candidate.request_snapshot,candidate.request_snapshot_hash,candidate.authorized_amount,candidate.booking_amount,candidate.currency,candidate.card_brand,candidate.payment_card_brand,candidate.card_last4,candidate.payment_card_last4,candidate.payment_method_label,candidate.quote_snapshot,candidate.itinerary_snapshot,candidate.policies_snapshot,candidate.authorization_text_version,candidate.expires_at,candidate.expires_at,now(),now()) returning * into a;
 update public.bookings set authorization_token=a.token,authorization_expires_at=a.expires_at,authorization_status='AWAITING_PASSENGER' where id=b.id;
 return to_jsonb(a);
end;
$fn$;
revoke all on function public.ft_prepare_manual_authorization(jsonb) from public,anon,authenticated;
grant execute on function public.ft_prepare_manual_authorization(jsonb) to service_role;

create or replace function public.ft_mark_manual_authorization_sent(p_booking uuid,p_token text,p_recipient text,p_actor text)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 b public.bookings%rowtype;
 a public.passenger_authorizations%rowtype;
 stamp timestamptz:=now();
 prior_stamp timestamptz;
 recipient text:=lower(trim(coalesce(p_recipient,'')));
begin
 select * into b from public.bookings where id=p_booking for update;
 if not found or b.deleted_at is not null or b.authorization_token is distinct from p_token or coalesce(p_token,'') !~ '^fta_[A-Za-z0-9_-]{32}$' or recipient='' or lower(trim(b.email)) is distinct from recipient
 or coalesce(b.status,'') in ('','DRAFT','CANCELLED','CANCELED','FAILED','REFUNDED','VOID','VOIDED','REAUTHORIZATION_REQUIRED') then raise exception 'AUTHORIZATION_LINK_INVALID'; end if;
 select * into a from public.passenger_authorizations where booking_id=b.id and token=p_token for update;
 if not found or a.authorization_revision is distinct from b.booking_revision or a.request_snapshot_hash is null
 or a.request_snapshot->>'bookingId' is distinct from b.id::text
 or (a.request_snapshot->>'bookingRevision')::integer is distinct from b.booking_revision
 or lower(trim(a.request_snapshot->'passenger'->>'email')) is distinct from recipient
 or coalesce(a.expires_at,a.authorization_expires_at,'-infinity'::timestamptz)<=now()
 or coalesce(a.expires_at,a.authorization_expires_at) is distinct from b.authorization_expires_at
 or not coalesce((lower(a.status)='pending' and a.consumed_at is null and b.authorization_status in ('AWAITING_PASSENGER','AWAITING_AUTHORIZATION') and b.status not in ('TICKETED','DONE','COMPLETED')) or (lower(a.status) in ('accepted','authorized') and a.consumed_at is not null and a.authorization_status='AUTHORIZED' and b.authorization_status='AUTHORIZED'),false)
 then raise exception 'AUTHORIZATION_LINK_INVALID'; end if;
 -- Idempotent per immutable authorization row, without logging its bearer token.
 select created_at into prior_stamp from public.audit_logs where booking_id=b.id and action='AUTHORIZATION_EMAIL_MANUALLY_SENT' and metadata->>'authorizationId'=a.id::text order by created_at desc limit 1;
 if found then return jsonb_build_object('success',true,'sentAt',prior_stamp,'alreadyRecorded',true); end if;
 update public.bookings set authorization_email_status='MANUALLY_SENT',authorization_email_sent_at=stamp,authorization_email_recipient=recipient,authorization_email_error=null where id=b.id;
 insert into public.email_deliveries(booking_id,confirmation_code,email_type,recipient,status,provider,provider_message_id,error_code,error_message,attempt_count,last_attempt_at,sent_at,updated_at)
 values(b.id,b.confirmation_code,'AUTHORIZATION',recipient,'MANUALLY_SENT','MANUAL',null,null,null,1,stamp,stamp,stamp)
 on conflict(booking_id,email_type) do update set recipient=excluded.recipient,status=excluded.status,provider=excluded.provider,provider_message_id=null,error_code=null,error_message=null,attempt_count=coalesce(public.email_deliveries.attempt_count,0)+1,last_attempt_at=stamp,sent_at=stamp,updated_at=stamp;
 insert into public.audit_logs(booking_id,action,old_value,new_value,actor,metadata,created_at)
 values(b.id,'AUTHORIZATION_EMAIL_MANUALLY_SENT',jsonb_build_object('status',b.authorization_email_status),jsonb_build_object('status','MANUALLY_SENT','recipient',recipient),coalesce(nullif(p_actor,''),'admin'),jsonb_build_object('authorizationId',a.id,'bookingRevision',b.booking_revision),stamp);
 return jsonb_build_object('success',true,'sentAt',stamp,'alreadyRecorded',false);
end;
$fn$;
revoke all on function public.ft_mark_manual_authorization_sent(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.ft_mark_manual_authorization_sent(uuid,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;

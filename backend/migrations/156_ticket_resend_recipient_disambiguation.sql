-- Explicit resends create a fresh delivery without modifying the original ticket or archive.
begin;
create or replace function public.ft_enqueue_independent_ticket_resend(p_source uuid,p_request uuid,p_recipient text,p_reason text,p_actor text,p_expected_revision integer)
returns jsonb language plpgsql security invoker set search_path='' as $resend$
declare src public.independent_ticket_deliveries%rowtype; t public.independent_tickets%rowtype; existing public.independent_ticket_deliveries%rowtype; new_id uuid; k text; v_recipient text:=lower(trim(p_recipient)); result jsonb;
begin
 if p_request is null or v_recipient is null or length(v_recipient) not between 3 and 254 or p_reason is null or length(trim(p_reason)) not between 3 and 500 then raise exception 'Invalid resend request'; end if;
 select * into src from public.independent_ticket_deliveries where id=p_source;
 if not found or src.status<>'sent' or src.pdf_path is null then return null; end if;
 select * into t from public.independent_tickets where id=src.ticket_id for update;
 if not found then return null; end if;
 k:=encode(sha256(convert_to('ft-ticket-resend:'||p_request::text,'UTF8')),'hex');
 select * into existing from public.independent_ticket_deliveries where idempotency_key=k;
 if found then
  if existing.ticket_id<>src.ticket_id or existing.payload->>'source_delivery_id' is distinct from src.id::text or existing.payload->>'recipient' is distinct from v_recipient or existing.payload->>'resend_reason' is distinct from trim(p_reason) then raise exception 'Resend request ID conflict'; end if;
  return jsonb_build_array(jsonb_build_object('id',existing.id,'recipient',v_recipient,'status',existing.status,'existing',true));
 end if;
 if t.revision<>p_expected_revision then raise exception 'Current ticket changed; review latest revision'; end if;
 if t.source_booking_id is not null and not exists(select 1 from public.bookings b where b.id=t.source_booking_id and b.deleted_at is null and upper(trim(coalesce(b.status::text,''))) not in ('CANCELLED','CANCELED','REFUNDED','VOID','VOIDED')) then raise exception 'Booking unavailable or cancelled'; end if;
 if exists(select 1 from public.independent_ticket_activity a where a.ticket_id=t.id and lower(a.recipient)=v_recipient and a.status in ('queued','processing','uncertain')) then raise exception 'Existing delivery needs reconciliation'; end if;
 if exists(select 1 from public.independent_ticket_activity a where lower(a.recipient)=v_recipient and a.provider_status in ('bounced','complained','suppressed')) or exists(select 1 from public.customer_service_email_activity a where lower(a.recipient)=v_recipient and a.status in ('bounced','complained','suppressed')) or exists(select 1 from public.travel_reminder_attempts a where lower(a.recipient_email)=v_recipient and a.delivery_status in ('bounced','complained','suppressed')) then raise exception 'Recipient requires delivery review'; end if;
 if (select count(*) from public.independent_ticket_deliveries d where d.ticket_id=t.id and lower(d.payload->>'recipient')=v_recipient and d.created_at>now()-interval '1 minute' and d.payload->>'delivery_action'='resend')>=1 then raise exception 'Wait one minute before resending the same ticket'; end if;
 insert into public.independent_ticket_deliveries(ticket_id,revision,idempotency_key,payload,actor)
 values(t.id,src.revision,k,src.payload||jsonb_build_object('recipient',v_recipient,'archive_path',src.pdf_path,'source_delivery_id',src.id,'group_key',coalesce(src.payload->>'group_key',src.idempotency_key),'delivery_action','resend','resend_reason',trim(p_reason),'resend_request_id',p_request,'validated_revision',t.revision),p_actor)
 returning id into new_id;
 return jsonb_build_array(jsonb_build_object('id',new_id,'recipient',v_recipient,'status','queued','existing',false));
end $resend$;
revoke execute on function public.ft_enqueue_independent_ticket_resend(uuid,uuid,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.ft_enqueue_independent_ticket_resend(uuid,uuid,text,text,text,integer) to service_role;
commit;

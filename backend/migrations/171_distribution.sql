begin;
set local lock_timeout='3s';
create table public.ft_entities(id text primary key, name text not null, category text not null check(category in ('company','airline','customer')),unique(category,name));
create unique index ft_single_company on public.ft_entities(category) where category='company';
insert into public.ft_entities values ('FARETRANSIT','FareTransit LLC','company'),('CUSTOMER','Customer','customer');
insert into public.ft_entities select 'AIR:'||merchant_code,max(merchant_name),'airline' from public.booking_payment_splits where merchant_type='AIRLINE' and merchant_code ~ '^[A-Z0-9]{2,3}$' group by merchant_code;
create function public.ft_entity(n text,c text default null) returns text language sql immutable set search_path='' as $$
 select case when regexp_replace(upper(n),'[[:space:]]','','g') in ('FARETRANSIT','FARETRANSITLLC') then 'FARETRANSIT'
 when c ~ '^[A-Z0-9]{2,3}$' then 'AIR:'||c
 when upper(trim(n)) in ('DELTA','DELTA AIRLINES','DELTA AIR LINES','DELTA AIRLINE') then 'AIR:DL'
 when upper(trim(n)) in ('JETBLUE','JETBLUE AIRLINES') then 'AIR:B6'
 when upper(trim(n))='SOUTHWEST AIRLINES' then 'AIR:WN'
 when upper(trim(n))='ALASKA AIRLINES' then 'AIR:AS' end
$$;
-- Only INSERTs. Every version is retained including draft withdrawals.
create table public.ft_postings(
 id uuid not null, revision int not null, request_id uuid unique not null,
 booking_id uuid not null references public.bookings(id), entity text not null references public.ft_entities(id),
 kind text not null check(kind in ('receipt','allocation','refund','reversal','adjustment')),
 state text not null check(state in ('draft','pending','authorized','settled','failed','removed','cancelled')),
 amount numeric(15,2) not null check(amount>0), currency text not null, day date not null,
 method text not null, reference text not null, notes text not null, related uuid, actor text not null,
 recorded_at timestamptz not null default clock_timestamp(),primary key(id,revision));
create index ft_posts_booking on public.ft_postings(booking_id,id,revision desc);
alter table public.ft_postings enable row level security;
alter table public.ft_entities enable row level security;
create view public.ft_latest with(security_invoker=true) as
 select distinct on(id) * from public.ft_postings order by id,revision desc;
-- Plans and ticket declarations are source documents. Never book them twice as cash.
create view public.ft_documents with(security_invoker=true) as
 select 'plan:'||s.id id,s.booking_id,public.ft_entity(merchant_name,merchant_code) entity,merchant_name original,amount::text amount,currency,created_at::date as day,'plan' state,transaction_reference reference
 from public.booking_payment_splits s where removed_at is null
 union all
 select 'ticket:'||t.id||':'||i,t.source_booking_id,public.ft_entity(m->>'merchant'),m->>'merchant',m->>'amount',m->>'currency',t.created_at::date,'declared '||(m->>'status'),t.reference
 from public.independent_tickets t cross join lateral jsonb_array_elements(t.draft#>'{payment,merchants}') with ordinality e(m,i);
create view public.ft_events with(security_invoker=true) as
 select id,booking_id,entity,kind,state,amount,currency,day,method,reference,notes,related,revision,'ledger' origin from public.ft_latest
 union all
 select id,booking_id,'CUSTOMER','receipt',case payment_status when 'PAID' then 'settled' when 'REFUNDED' then 'settled' when 'FAILED' then 'failed' else 'pending' end,
 coalesce(payment_amount,amount),currency,coalesce(paid_at,payment_date,created_at)::date,payment_provider,provider_payment_id,'Legacy payment • record date if settlement date missing',null,0,'payment' from public.payments
 union all
 select id,booking_id,'CUSTOMER','refund','settled',refund_amount,currency,coalesce(refund_timestamp,updated_at)::date,payment_provider,refund_reference_id,'Legacy refund',null,0,'payment' from public.payments where refund_amount>0
 union all
 select id,booking_id,'CUSTOMER','refund','settled',amount,currency,processed_at::date,'CRM',id::text,'Processed request',null,0,'request' from public.refund_requests where booking_id is not null and status='PROCESSED';
create view public.ft_balances with(security_invoker=true) as
 with sums as (
 select b.id,b.confirmation_code,b.currency,b.total_amount,b.ticket_status,b.status,b.payment_status legacy,b.deleted_at,
 coalesce(sum(e.amount) filter(where kind='receipt' and state='settled'),0) collected,
 coalesce(sum(e.amount) filter(where kind='refund' and state='settled'),0) refunded,
 coalesce(sum(e.amount) filter(where kind='allocation' and state in ('settled','pending','authorized')),0)
 - coalesce(sum(e.amount) filter(where kind in ('adjustment','reversal') and state='settled'),0) allocated,
 coalesce(sum(e.amount) filter(where kind='receipt' and state='authorized'),0) authorized,
 bool_or(kind='receipt' and state='failed') failed,
 bool_or(e.currency is distinct from b.currency and e.id is not null or e.id is not null and e.amount is null) mismatch
 from public.bookings b left join public.ft_events e on b.id=e.booking_id group by b.id)
 select *,case when refunded>=collected and refunded>0 or legacy='REFUNDED' and refunded=0 then 'REFUNDED'
 when refunded>0 then 'PARTIALLY_REFUNDED' when collected>=total_amount and collected>0 then 'PAID'
 when collected>0 then 'PARTIALLY_PAID' when authorized>0 then 'AWAITING_AUTHORIZATION'
 when failed then 'FAILED' else legacy end as financial_status,
 mismatch or refunded>collected or (legacy='REFUNDED' and refunded=0) or (legacy='PAID' and collected=0) as review
 from sums;
create function public.ft_record(p jsonb,who text) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare
 b ft_balances; old ft_postings; parent ft_postings; v ft_postings;
 bid uuid:=(p->>'booking_id')::uuid;
 req uuid:=(p->>'request_id')::uuid;
 target uuid:=coalesce((p->>'id')::uuid,req);
begin
 perform 1 from bookings where id=bid and deleted_at is null for update;
 if not found or nullif(trim(who),'') is null then raise exception 'Unknown booking or actor'; end if;
 select * into b from ft_balances where id=bid;
 select * into old from ft_postings where request_id=req;
 if found then
  if old.booking_id=bid and old.actor=who and old.id=target and old.reference=trim(p->>'reference') and old.amount=(p->>'amount')::numeric and old.state=p->>'state' and old.kind=p->>'kind' and old.entity=p->>'entity'
    and old.currency=p->>'currency' and old.day=(p->>'day')::date and old.method=trim(p->>'method')
    and old.notes=coalesce(p->>'notes','') and old.related is not distinct from nullif(p->>'related','')::uuid then return target; end if;
  raise exception 'Request conflict';
 end if;
 select * into old from ft_latest where id=target;
 if found then
  if old.booking_id<>bid or old.revision is distinct from (p->>'revision')::int or old.state not in ('draft','pending','authorized') then raise exception 'Stale or final transaction'; end if;
  if old.state<>'draft' and ((old.entity,old.amount,old.kind,old.reference,old.related) is distinct from
   (p->>'entity',(p->>'amount')::numeric,p->>'kind',trim(p->>'reference'),nullif(p->>'related','')::uuid) or p->>'state' not in ('settled','failed','cancelled')) then raise exception 'Only settle, fail or cancel pending entries'; end if;
 elsif p->>'id' is not null or p->>'state'='removed' then raise exception 'Unknown draft'; end if;
 if p->>'currency' is distinct from b.currency or b.currency not in ('USD','CAD','EUR','GBP','INR','AUD','NZD','MXN') or (p->>'amount') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$' then raise exception 'Check amount and booking currency'; end if;
 if length(trim(p->>'reference')) not between 1 and 100 or length(trim(p->>'method')) not between 1 and 50 or length(p->>'notes')>500 or concat(p->>'method',p->>'reference',p->>'notes') ~ '([0-9][ -]?){13,19}' then raise exception 'Check reference, method and notes. Do not enter card numbers'; end if;
 if p->>'entity' ~ '^AIR:[A-Z0-9]{2,3}$' then
  insert into ft_entities values(p->>'entity',p->>'entity','airline') on conflict do nothing;
 end if;
 if exists(select 1 from ft_events where booking_id=bid and (id<>target or origin<>'ledger') and lower(trim(reference))=lower(trim(p->>'reference')) and state not in ('removed','failed','cancelled')) then raise exception 'Reference already used on booking'; end if;
 insert into ft_postings values(target,coalesce(old.revision,0)+1,req,bid,p->>'entity',p->>'kind',p->>'state',(p->>'amount')::numeric,b.currency,(p->>'day')::date,trim(p->>'method'),trim(p->>'reference'),coalesce(p->>'notes',''),nullif(p->>'related','')::uuid,who,default) returning * into v;
 if (v.kind in ('receipt','refund'))<>(v.entity='CUSTOMER') or v.state='settled' and v.day>current_date then raise exception 'Invalid recipient or settlement date'; end if;
 if v.kind in ('reversal','adjustment') then
  select * into parent from ft_latest where id=v.related and booking_id=bid and entity=v.entity and kind='allocation' and state='settled';
  if not found or v.day<parent.day or v.notes='' or (select sum(amount) from ft_latest where related=v.related and state in ('pending','authorized','settled'))>parent.amount then raise exception 'Check original payment, reversal amount and reason'; end if;
 elsif v.related is not null then raise exception 'Unexpected related payment'; end if;
 if v.state in ('removed','cancelled','failed','draft') then return target; end if;
 if b.review and not (b.legacy='REFUNDED' and b.refunded=0 and not b.mismatch and v.kind='refund') then raise exception 'Reconcile legacy payment first'; end if;
 select * into b from ft_balances where id=bid;
 if b.total_amount is null or b.collected>b.total_amount or b.refunded>b.collected or (v.kind='allocation' and b.allocated>b.collected-b.refunded) then raise exception 'Amount exceeds available balance'; end if;
 if v.kind='refund' and (select sum(amount) from ft_latest where booking_id=bid and kind='refund' and state in ('pending','authorized'))+b.refunded>b.collected then raise exception 'Refund exceeds balance'; end if;
 if v.kind='refund' and exists(select 1 from refund_requests where booking_id=bid and status not in ('REJECTED','CANCELLED')) then raise exception 'Use existing refund workflow'; end if;
 return target;
end $$;
-- Processed refund requests are a separate source. Do not silently post a second refund.
create function public.ft_guard_refund() returns trigger language plpgsql set search_path=public,pg_temp as $$
declare b ft_balances;
begin
 if tg_op='UPDATE' and old.status='PROCESSED' and old.booking_id is not null then raise exception 'Processed refund is final'; end if;
 if new.status='PROCESSED' and new.booking_id is not null then
 perform 1 from bookings where id=new.booking_id for update;
 select * into b from ft_balances where id=new.booking_id;
 if new.currency is distinct from b.currency or new.processed_at is null or new.amount<=0 or b.refunded+new.amount>b.collected or exists(select 1 from ft_events where booking_id=b.id and kind='refund' and origin<>'request' and state in ('settled','pending','authorized')) then raise exception 'Reconcile existing refunds first'; end if;
 end if;
 return new;
end $$;
create trigger ft_guard_refund before insert or update on public.refund_requests for each row execute function public.ft_guard_refund();
revoke all on ft_entities,ft_postings,ft_latest,ft_events,ft_balances,ft_documents from public,anon,authenticated,service_role;
grant select on ft_entities,ft_postings,ft_latest,ft_events,ft_balances,ft_documents to service_role;
revoke execute on function ft_record(jsonb,text),ft_guard_refund(),ft_entity(text,text) from public,anon,authenticated;
grant execute on function ft_record(jsonb,text),ft_entity(text,text) to service_role;
-- Do not mix new receipts with an unrelated legacy settlement path.
create function public.ft_block_overlap() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 perform 1 from bookings where id=new.booking_id for update;
 if exists(select 1 from ft_latest where booking_id=new.booking_id and state in ('pending','authorized','settled'))
 and (tg_op='INSERT' or (old.payment_status,old.payment_amount,old.amount,old.refund_amount) is distinct from (new.payment_status,new.payment_amount,new.amount,new.refund_amount))
 then raise exception 'Use the transaction ledger for this booking'; end if;
 if tg_op='UPDATE' and old.payment_status in ('PAID','REFUNDED') and (old.payment_amount,old.amount,old.currency) is distinct from (new.payment_amount,new.amount,new.currency) then raise exception 'Use adjustments instead of overwriting collected payments'; end if;
 if new.refund_amount>0 and exists(select 1 from refund_requests where booking_id=new.booking_id and status='PROCESSED') then raise exception 'Reconcile processed refunds'; end if;
 return new;
end $$;
create trigger ft_block_overlap before insert or update of payment_status,payment_amount,amount,currency,refund_amount on public.payments for each row execute function public.ft_block_overlap();
revoke execute on function ft_block_overlap() from public,anon,authenticated;
create function public.ft_distribution(bid uuid) returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
 select jsonb_build_object(
 'directory',(select jsonb_agg(e) from ft_entities e),
 'bookings',(select jsonb_agg(to_jsonb(b)||jsonb_build_object('total_amount',total_amount::text,'collected',collected::text,'refunded',refunded::text,'allocated',allocated::text,'authorized',authorized::text)) from ft_balances b where bid is null or id=bid),
 'events',(select jsonb_agg(to_jsonb(e)||jsonb_build_object('amount',amount::text) order by day desc,id) from ft_events e where bid is null or booking_id=bid),
 'documents',(select jsonb_agg(d) from ft_documents d where bid is null or booking_id=bid),
 'audit',(select jsonb_agg(to_jsonb(p)||jsonb_build_object('amount',amount::text) order by recorded_at desc) from ft_postings p where booking_id=bid))
$$;
revoke execute on function ft_distribution(uuid) from public,anon,authenticated;
grant execute on function ft_distribution(uuid) to service_role;
commit;

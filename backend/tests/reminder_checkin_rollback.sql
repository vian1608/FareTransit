-- Synthetic records never commit. Never change any real user's state.
do $test$
declare
 bid uuid:=gen_random_uuid(); sid uuid; nid uuid; snap jsonb; feed jsonb;
 k text:='fixture:'||bid; other_key text:='other:'||bid; changed integer;
begin
 begin
  insert into public.bookings(id,confirmation_code,passenger_name,email,total_amount,status,itinerary_type,version)
  values(bid,'FT'||lpad(floor(random()*1000000)::text,6,'0'),'TEST','test@example.invalid',0,'TICKETED','ONE_WAY',1);
  for i in 1..9 loop
   insert into public.crm_checkin_schedules(booking_id,segment_slot,source_kind,status,fingerprint,departure_at,checkin_opens_at)
    values(bid,i::text,'canonical','scheduled','test',now()+interval '1 hour',now()) returning id into sid;
   insert into public.crm_checkin_notifications(schedule_id,status) values(sid,'active') returning id into nid;
   if i=8 then
    feed:=public.ft_crm_checkin_feed(k,'ALL',null,null,2,0);
    select jsonb_agg(x) into snap from jsonb_array_elements(feed->'snapshot') x
     join public.crm_checkin_notifications n on n.id=(x->>'id')::uuid
     join public.crm_checkin_schedules s on s.id=n.schedule_id where s.booking_id=bid;
    if jsonb_array_length(snap) is distinct from 8 then raise exception 'snapshot mismatch'; end if;
   end if;
  end loop;
  if public.ft_crm_checkin_ack(k,'OWN',gen_random_uuid(),null,snap)<>0 then raise exception 'wrong scope'; end if;
  changed:=public.ft_crm_checkin_ack(k,'ALL',null,null,snap);
  if changed<>8 then raise exception 'wrong count %',changed; end if;
  if public.ft_crm_checkin_ack(k,'ALL',null,null,snap)<>0 then raise exception 'replay'; end if;
  if (public.ft_crm_checkin_feed(k,'ALL',null,null)->>'unreadCount')::int<>(feed->>'unreadCount')::int-7
    or (public.ft_crm_checkin_feed(other_key,'ALL',null,null)->>'unreadCount')::int<>(feed->>'unreadCount')::int+1
    or exists(select from public.crm_checkin_notification_user_state where user_key=k and notification_id=nid)
    then raise exception 'account isolation or fresh alert failed'; end if;
  perform public.ft_crm_checkin_set_state(nid,k,'read','ALL',null,null);
  if (public.ft_crm_checkin_feed(k,'ALL',null,null)->>'unreadCount')::int<>(feed->>'unreadCount')::int-8 then raise exception 'last read'; end if;
  perform 1 from public.ft_reminder_dashboard limit 1;
  raise exception 'Discard synthetic test' using errcode='Z9001';
 exception when sqlstate 'Z9001' then null; end;
end $test$;

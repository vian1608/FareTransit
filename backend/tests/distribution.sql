-- Run inside BEGIN ... ROLLBACK after migration. No external provider calls.
do $test$
declare b uuid; p jsonb; r uuid; f ft_balances; s jsonb;
begin
 assert not has_function_privilege('authenticated','public.ft_record(jsonb,text)','execute');
 assert ft_entity('Fare Transit')=ft_entity('FARE TRANSIT LLC') and ft_entity('FareTransit LLC')='FARETRANSIT';
 insert into bookings(confirmation_code,passenger_name,email,total_amount,currency) values ('FT'||(100000+floor(random()*899999))::int,'Test Fixture','test@example.invalid',1000,'CAD') returning id into b;
 p=jsonb_build_object('booking_id',b,'day',current_date,'method','bank','currency','CAD','request_id',gen_random_uuid(),'reference','receipt1','kind','receipt','entity','CUSTOMER','amount','600.00','state','settled');
 r=ft_record(p,'qa');
 assert ft_record(p,'qa')=r;
 assert (select financial_status='PARTIALLY_PAID' from ft_balances where id=b);
 begin perform ft_record(p||jsonb_build_object('request_id',gen_random_uuid()),'qa');raise exception 'duplicate accepted' using errcode='22000';exception when raise_exception then assert sqlerrm like 'Reference%';end;
 perform ft_record(p||jsonb_build_object('request_id',gen_random_uuid(),'reference','receipt2','amount','400'),'qa');
 assert (select financial_status='PAID' from ft_balances where id=b);
 p=p||jsonb_build_object('kind','allocation','entity','AIR:B6','reference','air1','amount','350','request_id',gen_random_uuid(),'state','pending');
 r=ft_record(p,'qa');
 perform ft_record(p||jsonb_build_object('request_id',gen_random_uuid(),'id',r,'revision',1,'state','settled'),'qa');
 begin perform ft_record(p||jsonb_build_object('request_id',gen_random_uuid(),'id',r,'revision',2,'state','failed'),'qa');raise exception 'rewritten' using errcode='22000';exception when raise_exception then assert sqlerrm like 'Stale%';end;
 perform ft_record(p||jsonb_build_object('request_id',gen_random_uuid(),'reference','air2','amount','300','entity','AIR:AC'),'qa');
 perform ft_record(p||jsonb_build_object('request_id',gen_random_uuid(),'reference','ft1','entity','FARETRANSIT','state','settled'),'qa');
 assert (select allocated=1000 from ft_balances where id=b);
 begin perform ft_record(p||jsonb_build_object('request_id',gen_random_uuid(),'reference','over'),'qa');raise exception 'overspend' using errcode='22000';exception when raise_exception then assert sqlerrm like 'Amount%';end;
 perform ft_record(p||jsonb_build_object('request_id',gen_random_uuid(),'reference','reversal','related',r,'kind','reversal','notes','correction','amount','50.10','state','settled'),'qa');
 p=p||jsonb_build_object('entity','CUSTOMER','kind','refund','amount','50.10');
 perform ft_record(p||jsonb_build_object('request_id',gen_random_uuid(),'reference','failed','state','failed'),'qa');
 assert (select refunded=0 from ft_balances where id=b);
 perform ft_record(p||jsonb_build_object('request_id',gen_random_uuid(),'reference','partial','state','settled'),'qa');
 select * into f from ft_balances where id=b;
 assert f.refunded=50.10 and f.allocated=949.90 and f.financial_status='PARTIALLY_REFUNDED';
 s=ft_distribution(b);
 assert jsonb_array_length(s->'audit')=9 and jsonb_array_length(s->'events')=8;
 assert (select count(*)=1 from ft_entities where category='company');
end $test$;

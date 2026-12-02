-- All records are synthetic. Assertions fail CI on any behavior mismatch.
INSERT INTO public.role_permissions(role_id,permission_id,data_scope)
 SELECT '00000000-0000-4000-8000-000000000021',id,'OWN' FROM public.permissions WHERE key IN ('employee.workspace','bookings.flights.create','bookings.flights.view','bookings.hotels.view','bookings.cars.view','bookings.lookup_exact','bookings.notes.add');
DO $$
BEGIN
 IF has_function_privilege('anon','public.employee_booking_action(text,text,uuid,text,boolean,text,text,boolean,text,text,uuid,bigint)','EXECUTE') OR has_function_privilege('authenticated','public.employee_create_flight_draft(uuid,uuid,text,text,text,date,text,text)','EXECUTE') THEN RAISE EXCEPTION 'Public RPC exposure'; END IF;
 IF has_table_privilege('authenticated','public.booking_staff_events','SELECT') OR has_table_privilege('service_role','public.booking_staff_events','UPDATE') THEN RAISE EXCEPTION 'Audit privilege exposure'; END IF;
END $$;
SET ROLE service_role;
DO $$
DECLARE a uuid:='00000000-0000-4000-8000-000000000001'; b uuid:='00000000-0000-4000-8000-000000000002'; c uuid:='00000000-0000-4000-8000-000000000003'; suspended uuid:='00000000-0000-4000-8000-000000000004'; request uuid:='00000000-0000-4000-8000-000000000031'; result jsonb; ref text; bid uuid;
BEGIN
 result:=public.employee_create_flight_draft(a,request,'Alex','Morgan','Example',date '1980-01-01','test@example.test','+1 555 010 1234');
 IF result?'error' THEN RAISE EXCEPTION 'Draft creation: %',result; END IF;
 ref:=result->>'reference'; bid:=(result->>'id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.bookings WHERE id=bid AND assigned_agent_id=a AND created_by_staff_id=a AND status='DRAFT') THEN RAISE EXCEPTION 'Creator/assignee not saved'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.travellers WHERE booking_id=bid AND middle_name='Morgan' AND role='adult') THEN RAISE EXCEPTION 'Passenger identity not saved'; END IF;
 result:=public.employee_create_flight_draft(a,request,'Alex','Morgan','Example',date '1980-01-01','test@example.test','+1 555 010 1234');
 IF result->>'id'<>bid::text OR result->>'reused'<>'true' THEN RAISE EXCEPTION 'Idempotency failed'; END IF;
 result:=public.employee_booking_action('FLIGHT',ref,b,'Fake actor',false,'OWN','OPEN',false,NULL,NULL,NULL,NULL);
 IF result->>'error'<>'NOT_FOUND' THEN RAISE EXCEPTION 'B leaked A record: %',result; END IF;
 result:=public.employee_booking_action('FLIGHT',ref,b,'Fake actor',false,'OWN','OPEN',true,'Customer support',NULL,NULL,NULL);
 IF result->'booking'->>'restricted'<>'true' OR result->'booking'?'customerName' OR result->'booking'?'total' THEN RAISE EXCEPTION 'Restricted lookup leaked information: %',result; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.booking_staff_events WHERE booking_id=bid AND actor_user_id=b AND actor_name='Agent B' AND event_type='LOOKUP_OPENED') THEN RAISE EXCEPTION 'Open not attributed'; END IF;
 result:=public.employee_booking_action('FLIGHT',ref,b,'Fake actor',false,'OWN','NOTE',true,'Customer support','Customer requested callback.',NULL,NULL);
 IF result?'error' THEN RAISE EXCEPTION 'Support note failed'; END IF;
 result:=public.employee_booking_action('FLIGHT',ref,a,'Fake actor',false,'ALL','OPEN',false,NULL,NULL,NULL,NULL);
 IF result->>'error'<>'FORBIDDEN' THEN RAISE EXCEPTION 'Spoofed scope accepted'; END IF;
 result:=public.employee_booking_action('FLIGHT',ref,a,'Fake actor',true,'ALL','TRANSFER',false,'Invalid escalation',NULL,b,0);
 IF result->>'error'<>'FORBIDDEN' THEN RAISE EXCEPTION 'Spoofed owner accepted'; END IF;
 result:=public.employee_booking_action('FLIGHT',ref,NULL,'Owner',true,'ALL','TRANSFER',false,'Handover',NULL,b,0);
 IF result->>'assignedAgentId'<>b::text OR result->>'assignmentVersion'<>'1' THEN RAISE EXCEPTION 'Transfer failed: %',result; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bookings WHERE id=bid AND assigned_agent_id=b AND created_by_staff_id=a) THEN RAISE EXCEPTION 'Ownership transfer changed original creator'; END IF;
 result:=public.employee_booking_action('FLIGHT',ref,NULL,'Owner',true,'ALL','TRANSFER',false,'Stale transfer',NULL,c,0);
 IF result->>'error'<>'STALE_OR_FORBIDDEN' THEN RAISE EXCEPTION 'Stale transfer allowed'; END IF;
 result:=public.employee_booking_action('FLIGHT',ref,a,'Agent A',false,'OWN','NOTE',false,NULL,'Stale tab update',NULL,NULL);
 IF result->>'error'<>'NOT_FOUND' THEN RAISE EXCEPTION 'Former owner wrote to transferred booking'; END IF;
 result:=public.employee_booking_action('FLIGHT',bid::text,b,'Agent B',false,'OWN','OPEN',false,NULL,NULL,NULL,NULL);
 IF result->'booking'->>'restricted'<>'false' OR result->'booking'->>'customerName'<>'Alex Morgan Example' THEN RAISE EXCEPTION 'New owner UUID lookup failed'; END IF;
 result:=public.employee_booking_action('FLIGHT',ref,suspended,'Suspended',false,'OWN','OPEN',true,'Lookup attempt',NULL,NULL,NULL);
 IF result->>'error'<>'FORBIDDEN' THEN RAISE EXCEPTION 'Suspended account granted access'; END IF;
 result:=public.employee_create_flight_draft(a,request,'Alex','Morgan','Example',date '1980-01-01','test@example.test','+1 555 010 1234');
 IF result->>'error'<>'NOT_FOUND' THEN RAISE EXCEPTION 'Old idempotency key leaked transferred draft'; END IF;
 FOR i IN 1..14 LOOP result:=public.employee_booking_action('FLIGHT','NOT-FOUND-123',c,'Agent C',false,'OWN','OPEN',true,'Customer support',NULL,NULL,NULL); END LOOP;
 result:=public.employee_booking_action('FLIGHT','NOT-FOUND-123',c,'Agent C',false,'OWN','OPEN',true,'Customer support',NULL,NULL,NULL);
 IF result->>'error'<>'NOT_FOUND' THEN RAISE EXCEPTION '15th lookup should be permitted'; END IF;
 result:=public.employee_booking_action('FLIGHT',ref,c,'Agent C',false,'OWN','OPEN',true,'Customer support',NULL,NULL,NULL);
 IF result->>'error'<>'RATE_LIMIT' THEN RAISE EXCEPTION 'Lookup rate limiter failed'; END IF;
END $$;
RESET ROLE;
SELECT 'Employee workspace database integration passed' AS result;

INSERT INTO public.staff_users(id,name,role_id,team_id,status)
 SELECT '00000000-0000-4000-8000-000000000005','Pilot agent',id,NULL,'active' FROM public.staff_roles WHERE key='employee_pilot_agent';
SET ROLE service_role;
DO $$
DECLARE rid uuid; result jsonb; uid uuid:='00000000-0000-4000-8000-000000000005';
BEGIN
 SELECT id INTO rid FROM public.staff_roles WHERE key='employee_pilot_agent';
 result:=public.employee_manage_pilot(NULL,'Owner','GRANTS',rid,'[{"key":"employee.workspace","scope":"OWN"},{"key":"bookings.flights.view","scope":"ALL"}]');
 IF result->>'error'<>'INVALID_GRANTS' THEN RAISE EXCEPTION 'ALL grant accepted'; END IF;
 result:=public.employee_manage_pilot(NULL,'Owner','GRANTS',rid,'[{"key":"employee.workspace","scope":"OWN"},{"key":"bookings.flights.view","scope":"OWN"}]');
 IF result?'error' OR EXISTS(SELECT 1 FROM public.employee_effective_grants(rid) WHERE key='bookings.flights.create') THEN RAISE EXCEPTION 'Grant revocation failed'; END IF;
 result:=public.employee_manage_pilot(NULL,'Owner','STATUS',uid,'{"status":"suspended"}');
 IF result?'error' OR NOT EXISTS(SELECT 1 FROM public.staff_users WHERE id=uid AND status='suspended' AND employee_session_version=1) THEN RAISE EXCEPTION 'Suspension failed'; END IF;
 result:=public.employee_manage_pilot(NULL,'Owner','STATUS',uid,'{"status":"active"}');
 IF result?'error' OR NOT EXISTS(SELECT 1 FROM public.staff_users WHERE id=uid AND status='active' AND employee_session_version=2) THEN RAISE EXCEPTION 'Session epoch did not advance'; END IF;
END $$;
RESET ROLE;

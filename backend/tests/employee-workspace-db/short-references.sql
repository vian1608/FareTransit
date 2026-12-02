DO $$
BEGIN
 IF has_function_privilege('anon','public.allocate_short_flight_reference()','EXECUTE') OR has_function_privilege('authenticated','public.allocate_short_flight_reference()','EXECUTE') THEN RAISE EXCEPTION 'Public allocation permission'; END IF;
 IF has_table_privilege('authenticated','public.allocated_flight_references','SELECT') OR has_table_privilege('service_role','public.allocated_flight_references','DELETE') THEN RAISE EXCEPTION 'Registry privilege failure'; END IF;
END $$;
SET ROLE service_role;
DO $$
DECLARE first_ref text; next_ref text; existing_ref text; codes text[]:=ARRAY[]::text[]; v text;
BEGIN
 PERFORM setseed(0.42);
 first_ref:=public.allocate_short_flight_reference();
 IF first_ref !~ '^FT[1-9][0-9]{5}$' THEN RAISE EXCEPTION 'Unexpected reference: %',first_ref; END IF;
 -- Reset the random stream: the next attempt hits the previously allocated code.
 PERFORM setseed(0.42);
 next_ref:=public.allocate_short_flight_reference();
 IF next_ref=first_ref THEN RAISE EXCEPTION 'Previously allocated reference reused'; END IF;
 PERFORM setseed(0.81);
 existing_ref:='FT'||(100000+floor(random()*900000)::integer)::text;
 INSERT INTO public.bookings(confirmation_code,status) VALUES(existing_ref,'DRAFT') ON CONFLICT (confirmation_code) DO NOTHING;
 PERFORM setseed(0.81);
 v:=public.allocate_short_flight_reference();
 IF v=existing_ref THEN RAISE EXCEPTION 'Existing booking reference reused'; END IF;
 FOR i IN 1..250 LOOP
   v:=public.allocate_short_flight_reference();
   IF v !~ '^FT[1-9][0-9]{5}$' OR v=ANY(codes) THEN RAISE EXCEPTION 'Invalid or duplicate reference: %',v; END IF;
   codes:=array_append(codes,v);
 END LOOP;
 IF (SELECT count(*) FROM public.allocated_flight_references)<253 THEN RAISE EXCEPTION 'Allocation registry incomplete'; END IF;
END $$;
RESET ROLE;

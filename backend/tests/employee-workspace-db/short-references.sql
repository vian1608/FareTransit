DO $$
BEGIN
 IF has_function_privilege('anon','public.allocate_short_flight_reference()','EXECUTE') OR has_function_privilege('authenticated','public.allocate_short_flight_reference()','EXECUTE') THEN RAISE EXCEPTION 'Public allocation permission'; END IF;
END $$;
SET ROLE service_role;
DO $$
DECLARE first_ref text; next_ref text;
BEGIN
 first_ref:=public.allocate_short_flight_reference();
 IF first_ref<>'FT0000' THEN RAISE EXCEPTION 'Unexpected first reference: %',first_ref; END IF;
 INSERT INTO public.bookings(confirmation_code,status) VALUES('FT0001','DRAFT');
 next_ref:=public.allocate_short_flight_reference();
 IF next_ref<>'FT0002' THEN RAISE EXCEPTION 'Duplicate reference not skipped: %',next_ref; END IF;
 IF public.allocate_short_flight_reference()<>'FT0003' THEN RAISE EXCEPTION 'Non-reuse failed'; END IF;
END $$;
RESET ROLE;
SELECT setval('public.short_flight_reference_seq',9998,true);
SET ROLE service_role;
DO $$
BEGIN
 IF public.allocate_short_flight_reference()<>'FT9999' THEN RAISE EXCEPTION 'Upper bound wrong'; END IF;
 BEGIN PERFORM public.allocate_short_flight_reference(); RAISE EXCEPTION 'Allocator wrapped'; EXCEPTION WHEN SQLSTATE '2200H' THEN NULL; END;
END $$;
RESET ROLE;

-- Noncycling, durable flight reference allocation. Existing records are unchanged.
CREATE SEQUENCE IF NOT EXISTS public.short_flight_reference_seq AS integer MINVALUE 0 MAXVALUE 9999 START WITH 0 NO CYCLE;
REVOKE ALL ON SEQUENCE public.short_flight_reference_seq FROM PUBLIC,anon,authenticated;
GRANT USAGE,SELECT ON SEQUENCE public.short_flight_reference_seq TO service_role;
CREATE OR REPLACE FUNCTION public.allocate_short_flight_reference()
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $ft$
DECLARE candidate text;
BEGIN
 LOOP
   candidate := 'FT'||lpad(nextval('public.short_flight_reference_seq'::regclass)::text,4,'0');
   IF NOT EXISTS(SELECT 1 FROM public.bookings WHERE upper(confirmation_code)=candidate) THEN RETURN candidate; END IF;
 END LOOP;
END;
$ft$;
REVOKE ALL ON FUNCTION public.allocate_short_flight_reference() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_short_flight_reference() TO service_role;

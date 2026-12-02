-- Random six-digit flight reference allocation. No existing bookings are changed.
-- Registry is permanent: previously reserved references are not recycled.
CREATE TABLE IF NOT EXISTS public.allocated_flight_references (
 reference text PRIMARY KEY CHECK (reference ~ '^FT[1-9][0-9]{5}$'),
 allocated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.allocated_flight_references ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.allocated_flight_references FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.allocated_flight_references TO service_role;
INSERT INTO public.allocated_flight_references(reference)
 SELECT DISTINCT upper(confirmation_code) FROM public.bookings WHERE upper(confirmation_code) ~ '^FT[1-9][0-9]{5}$'
 ON CONFLICT (reference) DO NOTHING;

CREATE OR REPLACE FUNCTION public.allocate_short_flight_reference()
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $ft$
DECLARE candidate text; reserved text; start_number integer; attempt integer;
BEGIN
 -- These randomized display numbers are not security tokens.
 FOR attempt IN 1..128 LOOP
   candidate := 'FT'||(100000+floor(random()*900000)::integer)::text;
   IF EXISTS(SELECT 1 FROM public.bookings WHERE confirmation_code=candidate) THEN CONTINUE; END IF;
   INSERT INTO public.allocated_flight_references(reference) VALUES(candidate)
   ON CONFLICT (reference) DO NOTHING RETURNING reference INTO reserved;
   IF FOUND THEN RETURN reserved; END IF;
 END LOOP;
 -- Near capacity, probe the remaining namespace from a random starting point.
 start_number := floor(random()*900000)::integer;
 FOR candidate IN
   SELECT 'FT'||(100000+((start_number+n)%900000))::text
   FROM generate_series(0,899999) AS s(n)
   WHERE NOT EXISTS(SELECT 1 FROM public.allocated_flight_references a WHERE a.reference='FT'||(100000+((start_number+n)%900000))::text)
   AND NOT EXISTS(SELECT 1 FROM public.bookings b WHERE b.confirmation_code='FT'||(100000+((start_number+n)%900000))::text)
 LOOP
   INSERT INTO public.allocated_flight_references(reference) VALUES(candidate)
   ON CONFLICT (reference) DO NOTHING RETURNING reference INTO reserved;
   IF FOUND THEN RETURN reserved; END IF;
 END LOOP;
 RAISE EXCEPTION 'Flight booking reference capacity exhausted' USING ERRCODE='2200H';
END;
$ft$;
REVOKE ALL ON FUNCTION public.allocate_short_flight_reference() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_short_flight_reference() TO service_role;

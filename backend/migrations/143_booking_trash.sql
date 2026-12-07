-- Booking trash pilot: the original record and its children stay in place.
-- Existing flight deleted_at/deleted_by/delete_reason columns are reused.
BEGIN;

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS trash_purge_at timestamptz;
ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by text,
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS trash_purge_at timestamptz;
ALTER TABLE public.hotel_bookings
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by text,
  ADD COLUMN IF NOT EXISTS delete_reason text,
  ADD COLUMN IF NOT EXISTS trash_purge_at timestamptz;

CREATE INDEX IF NOT EXISTS booking_trash_expiry_idx ON public.bookings(trash_purge_at) WHERE trash_purge_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS reservation_trash_expiry_idx ON public.reservations(trash_purge_at) WHERE trash_purge_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS hotel_trash_expiry_idx ON public.hotel_bookings(trash_purge_at) WHERE trash_purge_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.booking_trash_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_type text NOT NULL CHECK (service_type IN ('FLIGHT','HOTEL','CAR')),
  booking_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('TRASHED','RESTORED','PURGED')),
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.booking_trash_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_trash_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.booking_trash_events TO service_role;

CREATE OR REPLACE FUNCTION public.booking_trash_transition(
  p_service_type text, p_booking_id uuid, p_action text, p_actor text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  t text;
  row_data jsonb;
  ts timestamptz;
  expiry timestamptz;
  reference text;
BEGIN
  t := CASE p_service_type WHEN 'FLIGHT' THEN 'bookings'
    WHEN 'CAR' THEN 'reservations' WHEN 'HOTEL' THEN 'hotel_bookings' END;
  IF t IS NULL OR p_action NOT IN ('TRASH','RESTORE') OR p_actor IS NULL OR p_actor = '' THEN
    RETURN jsonb_build_object('code','INVALID_REQUEST');
  END IF;
  EXECUTE format('SELECT to_jsonb(b) FROM public.%I b WHERE b.id = $1 FOR UPDATE', t)
    INTO row_data USING p_booking_id;
  IF row_data IS NULL OR (p_service_type = 'CAR' AND row_data->>'service_type' IS DISTINCT FROM 'CAR') THEN
    RETURN jsonb_build_object('code','NOT_FOUND');
  END IF;
  reference := coalesce(row_data->>'confirmation_code',row_data->>'booking_reference',row_data->>'hotel_code');
  IF p_service_type = 'FLIGHT' AND reference = 'TFS-2026-HQ39GA' THEN
    RETURN jsonb_build_object('code','PROTECTED_BOOKING');
  END IF;
  ts := clock_timestamp();
  expiry := (row_data->>'trash_purge_at')::timestamptz;
  IF p_action = 'TRASH' THEN
    IF row_data->>'deleted_at' IS NOT NULL THEN
      IF expiry IS NULL THEN RETURN jsonb_build_object('code','LEGACY_DELETION'); END IF;
      RETURN jsonb_build_object('code','OK','purgeAt',expiry);
    END IF;
    expiry := ts + interval '168 hours';
    EXECUTE format('UPDATE public.%I SET deleted_at=$1,deleted_by=$2,delete_reason=$3,trash_purge_at=$4 WHERE id=$5',t)
      USING ts, p_actor, 'Moved to booking trash', expiry, p_booking_id;
    INSERT INTO public.booking_trash_events(service_type,booking_id,action,actor)
      VALUES(p_service_type,p_booking_id,'TRASHED',p_actor);
    RETURN jsonb_build_object('code','OK','purgeAt',expiry);
  END IF;
  IF row_data->>'deleted_at' IS NULL THEN RETURN jsonb_build_object('code','OK'); END IF;
  IF expiry IS NULL THEN RETURN jsonb_build_object('code','LEGACY_DELETION'); END IF;
  IF expiry <= ts THEN RETURN jsonb_build_object('code','EXPIRED'); END IF;
  EXECUTE format('UPDATE public.%I SET deleted_at=NULL,deleted_by=NULL,delete_reason=NULL,trash_purge_at=NULL WHERE id=$1',t)
    USING p_booking_id;
  INSERT INTO public.booking_trash_events(service_type,booking_id,action,actor)
    VALUES(p_service_type,p_booking_id,'RESTORED',p_actor);
  RETURN jsonb_build_object('code','OK');
END;
$$;
REVOKE ALL ON FUNCTION public.booking_trash_transition(text,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.booking_trash_transition(text,uuid,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.list_booking_trash(p_limit integer DEFAULT 100,p_offset integer DEFAULT 0)
RETURNS TABLE(id uuid, service_type text, reference text, customer_name text, status text,
  deleted_at timestamptz, deleted_by text, purge_at timestamptz, restorable boolean)
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  SELECT x.*, x.purge_at > clock_timestamp() AS restorable FROM (
    SELECT b.id,'FLIGHT'::text AS service_type,b.confirmation_code::text AS reference,
      b.passenger_name::text AS customer_name,b.status::text AS status,b.deleted_at,
      b.deleted_by::text AS deleted_by,b.trash_purge_at AS purge_at
      FROM public.bookings b WHERE b.deleted_at IS NOT NULL AND b.trash_purge_at IS NOT NULL
    UNION ALL
    SELECT r.id,'CAR',r.booking_reference::text,r.customer_name::text,r.reservation_status::text,
      r.deleted_at,r.deleted_by::text,r.trash_purge_at
      FROM public.reservations r WHERE r.service_type='CAR' AND r.deleted_at IS NOT NULL AND r.trash_purge_at IS NOT NULL
    UNION ALL
    SELECT h.id,'HOTEL',h.hotel_code::text,h.customer_name::text,h.status::text,
      h.deleted_at,h.deleted_by::text,h.trash_purge_at
      FROM public.hotel_bookings h WHERE h.deleted_at IS NOT NULL AND h.trash_purge_at IS NOT NULL
  ) x ORDER BY x.deleted_at DESC,x.service_type,x.id
  LIMIT greatest(1,least(coalesce(p_limit,100),100)) OFFSET greatest(0,coalesce(p_offset,0))
$$;
REVOKE ALL ON FUNCTION public.list_booking_trash(integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_booking_trash(integer,integer) TO service_role;

-- Keep a service-role-only financial read model with trash rows included.
-- One read model for every FareTransit reservation service.
-- This eliminates Flight/Car/Hotel parity drift in search, dashboard, customers,
-- payments and customer-facing reservation lookup.

CREATE OR REPLACE VIEW public.canonical_reservations_financial
WITH (security_invoker = true)
AS
SELECT
  b.id,
  b.confirmation_code::text AS reference,
  'FLIGHT'::text AS service_type,
  COALESCE(b.status, 'PENDING')::text AS status,
  COALESCE(b.payment_status, 'PENDING')::text AS payment_status,
  b.authorization_status::text AS authorization_status,
  b.passenger_name::text AS customer_name,
  b.email::text AS customer_email,
  b.phone::text AS customer_phone,
  COALESCE(b.customer_price, b.total_amount, 0)::numeric AS total_amount,
  COALESCE(b.currency, 'USD')::text AS currency,
  (
    SELECT (s.departure_date::timestamp AT TIME ZONE 'UTC')
    FROM public.booking_itinerary_segments s
    WHERE s.booking_id = b.id
    ORDER BY COALESCE(s.segment_sequence, s.segment_order, 9999), s.id
    LIMIT 1
  ) AS travel_at,
  b.created_at,
  b.updated_at,
  b.assigned_agent_id,
  b.team_id,
  b.trip_id,
  (
    SELECT s.origin_airport::text
    FROM public.booking_itinerary_segments s
    WHERE s.booking_id = b.id
    ORDER BY COALESCE(s.segment_sequence, s.segment_order, 9999), s.id
    LIMIT 1
  ) AS origin,
  (
    SELECT s.destination_airport::text
    FROM public.booking_itinerary_segments s
    WHERE s.booking_id = b.id
    ORDER BY COALESCE(s.segment_sequence, s.segment_order, 9999) DESC, s.id DESC
    LIMIT 1
  ) AS destination,
  b.airline_name::text AS airline_name,
  NULL::text AS rental_company_name,
  NULL::text AS vehicle_name,
  NULL::text AS vehicle_category,
  NULL::text AS pickup_location,
  NULL::timestamptz AS pickup_at,
  NULL::text AS dropoff_location,
  NULL::timestamptz AS dropoff_at,
  COALESCE(b.supplier_confirmation_code, b.supplier_confirmation)::text AS supplier_confirmation,
  NULL::text AS property_name,
  NULL::date AS check_in,
  NULL::date AS check_out,
  NULL::text AS supplier_name
FROM public.bookings b
WHERE b.deleted_at IS NULL OR b.trash_purge_at IS NOT NULL

UNION ALL

SELECT
  r.id,
  r.booking_reference::text AS reference,
  'CAR'::text AS service_type,
  COALESCE(r.reservation_status, 'DRAFT')::text AS status,
  COALESCE(r.payment_status, 'PENDING')::text AS payment_status,
  COALESCE(r.authorization_status, 'NONE')::text AS authorization_status,
  r.customer_name::text AS customer_name,
  r.customer_email::text AS customer_email,
  r.customer_phone::text AS customer_phone,
  COALESCE(r.total_amount, 0)::numeric AS total_amount,
  COALESCE(r.currency, 'USD')::text AS currency,
  c.pickup_at AS travel_at,
  r.created_at,
  r.updated_at,
  r.assigned_agent_id,
  r.team_id,
  r.trip_id,
  c.pickup_location::text AS origin,
  c.dropoff_location::text AS destination,
  NULL::text AS airline_name,
  c.rental_company_name::text AS rental_company_name,
  c.vehicle_name::text AS vehicle_name,
  c.vehicle_category::text AS vehicle_category,
  c.pickup_location::text AS pickup_location,
  c.pickup_at,
  c.dropoff_location::text AS dropoff_location,
  c.dropoff_at,
  c.supplier_confirmation::text AS supplier_confirmation,
  NULL::text AS property_name,
  NULL::date AS check_in,
  NULL::date AS check_out,
  NULL::text AS supplier_name
FROM public.reservations r
LEFT JOIN public.car_reservations c ON c.reservation_id = r.id
WHERE r.service_type = 'CAR'

UNION ALL

SELECT
  h.id,
  h.hotel_code::text AS reference,
  'HOTEL'::text AS service_type,
  COALESCE(h.status, 'REQUESTED')::text AS status,
  COALESCE(h.payment_status, 'PENDING')::text AS payment_status,
  NULL::text AS authorization_status,
  h.customer_name::text AS customer_name,
  h.customer_email::text AS customer_email,
  h.customer_phone::text AS customer_phone,
  COALESCE(h.total, 0)::numeric AS total_amount,
  COALESCE(h.currency, 'USD')::text AS currency,
  (h.check_in::timestamp AT TIME ZONE 'UTC') AS travel_at,
  h.created_at,
  h.updated_at,
  h.assigned_agent_id,
  h.team_id,
  h.trip_id,
  h.destination::text AS origin,
  h.destination::text AS destination,
  NULL::text AS airline_name,
  NULL::text AS rental_company_name,
  NULL::text AS vehicle_name,
  NULL::text AS vehicle_category,
  NULL::text AS pickup_location,
  NULL::timestamptz AS pickup_at,
  NULL::text AS dropoff_location,
  NULL::timestamptz AS dropoff_at,
  h.supplier_confirmation_number::text AS supplier_confirmation,
  h.property_name::text AS property_name,
  h.check_in,
  h.check_out,
  h.supplier_name::text AS supplier_name
FROM public.hotel_bookings h;

COMMENT ON VIEW public.canonical_reservations_financial IS
  'Financial read model for FareTransit Flight, Car and Hotel reservations.';

REVOKE ALL ON public.canonical_reservations_financial FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.canonical_reservations_financial TO service_role;

-- Normal read model excludes all trashed booking types.
-- One read model for every FareTransit reservation service.
-- This eliminates Flight/Car/Hotel parity drift in search, dashboard, customers,
-- payments and customer-facing reservation lookup.

CREATE OR REPLACE VIEW public.canonical_reservations
WITH (security_invoker = true)
AS
SELECT
  b.id,
  b.confirmation_code::text AS reference,
  'FLIGHT'::text AS service_type,
  COALESCE(b.status, 'PENDING')::text AS status,
  COALESCE(b.payment_status, 'PENDING')::text AS payment_status,
  b.authorization_status::text AS authorization_status,
  b.passenger_name::text AS customer_name,
  b.email::text AS customer_email,
  b.phone::text AS customer_phone,
  COALESCE(b.customer_price, b.total_amount, 0)::numeric AS total_amount,
  COALESCE(b.currency, 'USD')::text AS currency,
  (
    SELECT (s.departure_date::timestamp AT TIME ZONE 'UTC')
    FROM public.booking_itinerary_segments s
    WHERE s.booking_id = b.id
    ORDER BY COALESCE(s.segment_sequence, s.segment_order, 9999), s.id
    LIMIT 1
  ) AS travel_at,
  b.created_at,
  b.updated_at,
  b.assigned_agent_id,
  b.team_id,
  b.trip_id,
  (
    SELECT s.origin_airport::text
    FROM public.booking_itinerary_segments s
    WHERE s.booking_id = b.id
    ORDER BY COALESCE(s.segment_sequence, s.segment_order, 9999), s.id
    LIMIT 1
  ) AS origin,
  (
    SELECT s.destination_airport::text
    FROM public.booking_itinerary_segments s
    WHERE s.booking_id = b.id
    ORDER BY COALESCE(s.segment_sequence, s.segment_order, 9999) DESC, s.id DESC
    LIMIT 1
  ) AS destination,
  b.airline_name::text AS airline_name,
  NULL::text AS rental_company_name,
  NULL::text AS vehicle_name,
  NULL::text AS vehicle_category,
  NULL::text AS pickup_location,
  NULL::timestamptz AS pickup_at,
  NULL::text AS dropoff_location,
  NULL::timestamptz AS dropoff_at,
  COALESCE(b.supplier_confirmation_code, b.supplier_confirmation)::text AS supplier_confirmation,
  NULL::text AS property_name,
  NULL::date AS check_in,
  NULL::date AS check_out,
  NULL::text AS supplier_name
FROM public.bookings b
WHERE b.deleted_at IS NULL

UNION ALL

SELECT
  r.id,
  r.booking_reference::text AS reference,
  'CAR'::text AS service_type,
  COALESCE(r.reservation_status, 'DRAFT')::text AS status,
  COALESCE(r.payment_status, 'PENDING')::text AS payment_status,
  COALESCE(r.authorization_status, 'NONE')::text AS authorization_status,
  r.customer_name::text AS customer_name,
  r.customer_email::text AS customer_email,
  r.customer_phone::text AS customer_phone,
  COALESCE(r.total_amount, 0)::numeric AS total_amount,
  COALESCE(r.currency, 'USD')::text AS currency,
  c.pickup_at AS travel_at,
  r.created_at,
  r.updated_at,
  r.assigned_agent_id,
  r.team_id,
  r.trip_id,
  c.pickup_location::text AS origin,
  c.dropoff_location::text AS destination,
  NULL::text AS airline_name,
  c.rental_company_name::text AS rental_company_name,
  c.vehicle_name::text AS vehicle_name,
  c.vehicle_category::text AS vehicle_category,
  c.pickup_location::text AS pickup_location,
  c.pickup_at,
  c.dropoff_location::text AS dropoff_location,
  c.dropoff_at,
  c.supplier_confirmation::text AS supplier_confirmation,
  NULL::text AS property_name,
  NULL::date AS check_in,
  NULL::date AS check_out,
  NULL::text AS supplier_name
FROM public.reservations r
LEFT JOIN public.car_reservations c ON c.reservation_id = r.id
WHERE r.service_type = 'CAR' AND r.deleted_at IS NULL

UNION ALL

SELECT
  h.id,
  h.hotel_code::text AS reference,
  'HOTEL'::text AS service_type,
  COALESCE(h.status, 'REQUESTED')::text AS status,
  COALESCE(h.payment_status, 'PENDING')::text AS payment_status,
  NULL::text AS authorization_status,
  h.customer_name::text AS customer_name,
  h.customer_email::text AS customer_email,
  h.customer_phone::text AS customer_phone,
  COALESCE(h.total, 0)::numeric AS total_amount,
  COALESCE(h.currency, 'USD')::text AS currency,
  (h.check_in::timestamp AT TIME ZONE 'UTC') AS travel_at,
  h.created_at,
  h.updated_at,
  h.assigned_agent_id,
  h.team_id,
  h.trip_id,
  h.destination::text AS origin,
  h.destination::text AS destination,
  NULL::text AS airline_name,
  NULL::text AS rental_company_name,
  NULL::text AS vehicle_name,
  NULL::text AS vehicle_category,
  NULL::text AS pickup_location,
  NULL::timestamptz AS pickup_at,
  NULL::text AS dropoff_location,
  NULL::timestamptz AS dropoff_at,
  h.supplier_confirmation_number::text AS supplier_confirmation,
  h.property_name::text AS property_name,
  h.check_in,
  h.check_out,
  h.supplier_name::text AS supplier_name
FROM public.hotel_bookings h WHERE h.deleted_at IS NULL;

COMMENT ON VIEW public.canonical_reservations IS
  'Canonical read model for FareTransit Flight, Car and Hotel reservations.';

COMMIT;

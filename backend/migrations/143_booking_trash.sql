-- Booking trash pilot: the original record and its children stay in place.
-- Existing flight deleted_at/deleted_by/delete_reason columns are reused.
BEGIN;

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS trash_purge_at timestamptz,
  ADD COLUMN IF NOT EXISTS delete_reason text;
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

-- Holds are system/operator managed; the CRM has no force-delete operation.
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS trash_legal_hold boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS trash_purge_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS trash_hold_reason text;
ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS trash_legal_hold boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS trash_purge_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS trash_hold_reason text;
ALTER TABLE public.hotel_bookings
  ADD COLUMN IF NOT EXISTS trash_legal_hold boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS trash_purge_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS trash_hold_reason text;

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
  IF t IS NULL OR p_action IS NULL OR p_action NOT IN ('TRASH','RESTORE') OR p_actor IS NULL OR p_actor = '' THEN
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
    EXECUTE format('UPDATE public.%I SET deleted_at=$1,deleted_by=$2,delete_reason=$3,trash_purge_at=$4,trash_purge_checked_at=NULL,trash_hold_reason=NULL WHERE id=$5',t)
      USING ts, p_actor, 'Moved to booking trash', expiry, p_booking_id;
    INSERT INTO public.booking_trash_events(service_type,booking_id,action,actor)
      VALUES(p_service_type,p_booking_id,'TRASHED',p_actor);
    RETURN jsonb_build_object('code','OK','purgeAt',expiry);
  END IF;
  IF row_data->>'deleted_at' IS NULL THEN RETURN jsonb_build_object('code','OK'); END IF;
  IF expiry IS NULL THEN RETURN jsonb_build_object('code','LEGACY_DELETION'); END IF;
  IF expiry <= ts THEN RETURN jsonb_build_object('code','EXPIRED'); END IF;
  EXECUTE format('UPDATE public.%I SET deleted_at=NULL,deleted_by=NULL,delete_reason=NULL,trash_purge_at=NULL,trash_purge_checked_at=NULL,trash_hold_reason=NULL WHERE id=$1',t)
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
  deleted_at timestamptz, deleted_by text, purge_at timestamptz, hold_reason text, restorable boolean)
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  SELECT x.*, x.purge_at > clock_timestamp() AS restorable FROM (
    SELECT b.id,'FLIGHT'::text AS service_type,b.confirmation_code::text AS reference,
      b.passenger_name::text AS customer_name,b.status::text AS status,b.deleted_at,
      b.deleted_by::text AS deleted_by,b.trash_purge_at AS purge_at,CASE WHEN b.trash_legal_hold THEN 'Legal retention hold' ELSE b.trash_hold_reason END AS hold_reason
      FROM public.bookings b WHERE b.deleted_at IS NOT NULL AND b.trash_purge_at IS NOT NULL
    UNION ALL
    SELECT r.id,'CAR',r.booking_reference::text,r.customer_name::text,r.reservation_status::text,
      r.deleted_at,r.deleted_by::text,r.trash_purge_at,CASE WHEN r.trash_legal_hold THEN 'Legal retention hold' ELSE r.trash_hold_reason END
      FROM public.reservations r WHERE r.service_type='CAR' AND r.deleted_at IS NOT NULL AND r.trash_purge_at IS NOT NULL
    UNION ALL
    SELECT h.id,'HOTEL',h.hotel_code::text,h.customer_name::text,h.status::text,
      h.deleted_at,h.deleted_by::text,h.trash_purge_at,CASE WHEN h.trash_legal_hold THEN 'Legal retention hold' ELSE h.trash_hold_reason END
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

-- Conservative permanent deletion pilot. Only known, owned, leaf child rows
-- with verified ON DELETE CASCADE may be removed. Unknown, financial,
-- authorization, audit, external booking and storage dependencies are held.
-- Never call this on production until the actual FK and storage inventory has
-- been validated. The separate ops SQL enables hourly scheduling explicitly.
CREATE OR REPLACE FUNCTION public.purge_expired_booking_trash(p_limit integer DEFAULT 25)
RETURNS TABLE(service_type text, booking_id uuid, result text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  kind text; t text; r jsonb; target_id uuid; parent_oid oid;
  ref text; reason text; fk record; link record; found_link boolean;
  allowed_children text[] := ARRAY['travellers','contacts','flights','booking_itinerary_segments',
    'booking_service_requests','car_reservations','reservation_travellers'];
  approved_links text[]; affected integer;
BEGIN
  FOREACH kind IN ARRAY ARRAY['FLIGHT','CAR','HOTEL'] LOOP
    t := CASE kind WHEN 'FLIGHT' THEN 'bookings' WHEN 'CAR' THEN 'reservations' ELSE 'hotel_bookings' END;
    parent_oid := to_regclass(format('public.%I',t));
    FOR r IN EXECUTE format(
      'SELECT to_jsonb(b) FROM public.%I b WHERE deleted_at IS NOT NULL AND trash_purge_at <= clock_timestamp() AND %s
       ORDER BY trash_purge_checked_at NULLS FIRST,trash_purge_at,id LIMIT $1 FOR UPDATE SKIP LOCKED',
       t,CASE WHEN kind='CAR' THEN 'service_type=''CAR''' ELSE 'true' END)
       USING greatest(1,least(coalesce(p_limit,25),100))
    LOOP
      target_id := (r->>'id')::uuid;
      ref := coalesce(r->>'confirmation_code',r->>'booking_reference',r->>'hotel_code');
      reason := NULL;
      approved_links := ARRAY[]::text[];
      BEGIN
        IF (r->>'trash_legal_hold')::boolean THEN reason := 'Legal retention hold';
        ELSIF kind='FLIGHT' AND ref='TFS-2026-HQ39GA' THEN reason := 'Protected booking';
        ELSIF upper(coalesce(r->>'status',r->>'reservation_status','')) NOT IN
          ('DRAFT','PENDING','REQUESTED','INQUIRY','CANCELLED','CANCELED','FAILED') THEN reason := 'Operational status requires review';
        ELSIF upper(coalesce(r->>'payment_status','')) NOT IN ('PENDING','UNPAID','NOT_PAID','NONE') THEN reason := 'Financial retention review';
        ELSIF upper(coalesce(r->>'authorization_status','NONE')) NOT IN ('NONE','DRAFT','NOT_STARTED','PENDING') THEN reason := 'Authorization retention review';
        ELSIF coalesce(nullif(btrim(r->>'supplier_confirmation_code'),''),nullif(btrim(r->>'supplier_confirmation'),''),
          nullif(btrim(r->>'supplier_confirmation_number'),''),nullif(btrim(r->>'airline_confirmation_number'),''),
          nullif(btrim(r->>'ticket_number'),''),nullif(btrim(r->>'pnr'),'')) IS NOT NULL THEN reason := 'External reservation or ticket retention review';
        ELSIF kind='CAR' AND EXISTS (SELECT 1 FROM public.car_reservations c WHERE c.reservation_id=target_id AND nullif(btrim(c.supplier_confirmation),'') IS NOT NULL) THEN reason := 'Supplier booking retention review';
        END IF;
        IF reason IS NULL THEN
          -- Check every direct foreign key, including non-public schemas. Only
          -- single-column cascading owned children with no further FK children
          -- are approved. Unknown compound keys fail closed.
          FOR fk IN SELECT c.conrelid,c.confdeltype,n.nspname,cl.relname,
            cardinality(c.conkey) AS key_count, a.attname AS child_column,
            pa.attname AS parent_column
            FROM pg_catalog.pg_constraint c
            JOIN pg_catalog.pg_class cl ON cl.oid=c.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid=cl.relnamespace
            LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
            LEFT JOIN pg_catalog.pg_attribute pa ON pa.attrelid=c.confrelid AND pa.attnum=c.confkey[1]
            WHERE c.contype='f' AND c.confrelid=parent_oid
          LOOP
            IF fk.key_count<>1 OR fk.parent_column IS DISTINCT FROM 'id' THEN
              reason := 'Unreviewed compound dependency'; EXIT;
            END IF;
            EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I WHERE %I=$1)',fk.nspname,fk.relname,fk.child_column) INTO found_link USING target_id;
            IF fk.nspname='public' AND fk.relname=ANY(allowed_children) AND fk.confdeltype='c'
              AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.contype='f' AND c.confrelid=fk.conrelid) THEN
              approved_links := array_append(approved_links,fk.relname||'.'||fk.child_column);
            ELSIF found_link THEN
              reason := 'Retained dependency: '||fk.nspname||'.'||fk.relname; EXIT;
            END IF;
          END LOOP;
        END IF;
        IF reason IS NULL THEN
          -- Some legacy links are not foreign keys. Fail closed if another
          -- table has a matching booking/reservation/entity identifier. The
          -- independent lifecycle audit is intentionally preserved.
          FOR link IN SELECT c.table_name,c.column_name
            FROM information_schema.columns c
            JOIN information_schema.tables it ON it.table_schema=c.table_schema AND it.table_name=c.table_name
            WHERE c.table_schema='public' AND it.table_type='BASE TABLE'
              AND c.table_name NOT IN (t,'booking_trash_events')
              AND c.column_name IN ('booking_id','reservation_id','hotel_booking_id','entity_id','source_booking_id',
                'booking_reference','confirmation_code','entity_code','source_booking_reference','reservation_reference','hotel_code')
          LOOP
            IF link.table_name||'.'||link.column_name=ANY(approved_links) THEN CONTINUE; END IF;
            IF link.column_name IN ('booking_id','reservation_id','hotel_booking_id','entity_id','source_booking_id') THEN
              EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE %I::text=$1)',link.table_name,link.column_name)
                INTO found_link USING target_id::text;
            ELSE
              EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE %I::text=$1)',link.table_name,link.column_name)
                INTO found_link USING ref;
            END IF;
            IF found_link THEN
              -- The parent of an approved direct cascading child is already
              -- checked above. A separate non-FK reference still needs review.
              reason := 'Retained reference: '||link.table_name; EXIT;
            END IF;
          END LOOP;
        END IF;
        IF reason IS NULL THEN
          EXECUTE format('DELETE FROM public.%I WHERE id=$1 AND deleted_at IS NOT NULL AND trash_purge_at <= clock_timestamp()',t)
            USING target_id;
          GET DIAGNOSTICS affected = ROW_COUNT;
          IF affected <> 1 THEN RAISE EXCEPTION 'Expected exactly one purged booking'; END IF;
          INSERT INTO public.booking_trash_events(service_type,booking_id,action,actor)
            VALUES(kind,target_id,'PURGED','system:booking-trash');
          service_type := kind; booking_id := target_id; result := 'PURGED'; RETURN NEXT;
        ELSE
          EXECUTE format('UPDATE public.%I SET trash_hold_reason=$1,trash_purge_checked_at=clock_timestamp() WHERE id=$2',t)
            USING reason,target_id;
          service_type := kind; booking_id := target_id; result := 'HELD'; RETURN NEXT;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        -- Subtransaction rolls back this row and its cascades before holding it.
        EXECUTE format('UPDATE public.%I SET trash_hold_reason=$1,trash_purge_checked_at=clock_timestamp() WHERE id=$2',t)
          USING 'Cleanup failed; database review required ('||SQLSTATE||')',target_id;
        service_type := kind; booking_id := target_id; result := 'ERROR'; RETURN NEXT;
      END;
    END LOOP;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_expired_booking_trash(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_booking_trash(integer) TO service_role;

COMMIT;

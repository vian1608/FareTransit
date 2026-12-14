-- Additive employee ownership foundation. Apply first in an isolated database.
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS created_by_staff_id uuid REFERENCES public.staff_users(id);
ALTER TABLE public.hotel_bookings ADD COLUMN IF NOT EXISTS created_by_staff_id uuid REFERENCES public.staff_users(id);
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS created_by_staff_id uuid REFERENCES public.staff_users(id);
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS assignment_version bigint NOT NULL DEFAULT 0;
ALTER TABLE public.hotel_bookings ADD COLUMN IF NOT EXISTS assignment_version bigint NOT NULL DEFAULT 0;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS assignment_version bigint NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.booking_staff_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 service_type text NOT NULL CHECK(service_type IN ('FLIGHT','HOTEL','CAR')),
 booking_id uuid NOT NULL,
 event_type text NOT NULL CHECK(event_type IN ('OPENED','LOOKUP_OPENED','NOTE_ADDED','REASSIGNED','CREATED')),
 actor_user_id uuid REFERENCES public.staff_users(id),
 actor_name text NOT NULL,
 previous_agent_id uuid REFERENCES public.staff_users(id),
 new_agent_id uuid REFERENCES public.staff_users(id),
 body text,
 reason text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS booking_staff_events_entity_time ON public.booking_staff_events(service_type,booking_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS booking_staff_events_actor_time ON public.booking_staff_events(actor_user_id,created_at DESC);
ALTER TABLE public.booking_staff_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_staff_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.booking_staff_events TO service_role;

CREATE TABLE IF NOT EXISTS public.employee_lookup_attempts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_user_id uuid NOT NULL REFERENCES public.staff_users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS employee_lookup_attempts_actor_time ON public.employee_lookup_attempts(actor_user_id,created_at DESC);
ALTER TABLE public.employee_lookup_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_lookup_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.employee_lookup_attempts TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.employee_lookup_attempts_id_seq TO service_role;

INSERT INTO public.permissions(key,description) VALUES
 ('employee.workspace','Access the isolated employee workspace'),
 ('bookings.lookup_exact','Restricted exact-reference support lookup'),
 ('bookings.notes.add','Add attributed booking documentation'),
 ('bookings.assign','Transfer booking ownership')
ON CONFLICT (key) DO NOTHING;
-- No employee role is granted access automatically. The owner explicitly provisions pilot accounts.
INSERT INTO public.role_permissions(role_id,permission_id,data_scope)
SELECT r.id,p.id,'ALL' FROM public.staff_roles r CROSS JOIN public.permissions p
WHERE r.key='owner' AND p.key IN ('employee.workspace','bookings.lookup_exact','bookings.notes.add','bookings.assign')
ON CONFLICT (role_id,permission_id) DO NOTHING;

-- Service-only, invoker-security RPC. It resolves the actual source row and
-- serializes operations on that row so assignment + audit are atomic.
ALTER TABLE public.staff_users ADD COLUMN IF NOT EXISTS employee_session_version integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS public.employee_role_overrides(role_id uuid PRIMARY KEY REFERENCES public.staff_roles(id),grants jsonb NOT NULL);
ALTER TABLE public.employee_role_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_role_overrides FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.employee_role_overrides TO service_role;
CREATE OR REPLACE FUNCTION public.employee_effective_grants(p_role uuid)
RETURNS TABLE(id uuid,key text,data_scope text) LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT p.id,p.key,g->>'scope' FROM public.employee_role_overrides o CROSS JOIN LATERAL jsonb_array_elements(o.grants) g JOIN public.permissions p ON p.key=g->>'key' WHERE o.role_id=p_role
 UNION ALL
 SELECT p.id,p.key,rp.data_scope FROM public.role_permissions rp JOIN public.permissions p ON p.id=rp.permission_id WHERE rp.role_id=p_role AND NOT EXISTS(SELECT 1 FROM public.employee_role_overrides WHERE role_id=p_role);
$$;
REVOKE ALL ON FUNCTION public.employee_effective_grants(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.employee_effective_grants(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.employee_booking_action(
 p_type text,p_reference text,p_actor uuid,p_actor_name text,p_owner boolean,
 p_scope text,p_action text,p_allow_lookup boolean,p_reason text,p_note text,
 p_new_agent uuid,p_expected_version bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
 v_id uuid; v_assignee uuid; v_team uuid; v_creator uuid; v_version bigint;
 v_actor_team uuid; v_actor_name text; v_target_team uuid; v_in_scope boolean;
 v_restricted boolean; v_events jsonb; v_summary jsonb; v_active boolean; v_role_id uuid; v_role_key text; v_live_scope text;
BEGIN
 IF p_action NOT IN ('OPEN','NOTE','TRANSFER') OR p_type NOT IN ('FLIGHT','HOTEL','CAR') THEN RAISE EXCEPTION 'invalid action' USING ERRCODE='22023'; END IF;
 IF p_actor IS NOT NULL THEN
  SELECT s.team_id,s.name,(s.status='active'),s.role_id,r.key INTO v_actor_team,v_actor_name,v_active,v_role_id,v_role_key FROM public.staff_users s JOIN public.staff_roles r ON r.id=s.role_id WHERE s.id=p_actor FOR UPDATE OF s;
  IF NOT COALESCE(v_active,false) OR (p_owner AND v_role_key<>'owner') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  IF NOT p_owner THEN
   IF NOT EXISTS(SELECT 1 FROM public.employee_effective_grants(v_role_id) p WHERE p.key='employee.workspace') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
   SELECT p.data_scope INTO v_live_scope FROM public.employee_effective_grants(v_role_id) p WHERE p.key=CASE p_type WHEN 'FLIGHT' THEN 'bookings.flights.view' WHEN 'HOTEL' THEN 'bookings.hotels.view' ELSE 'bookings.cars.view' END;
   IF v_live_scope IS NULL OR v_live_scope IS DISTINCT FROM p_scope THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
   IF p_action='TRANSFER' THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
   IF p_allow_lookup AND NOT EXISTS(SELECT 1 FROM public.employee_effective_grants(v_role_id) p WHERE p.key='bookings.lookup_exact') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
   IF p_action='NOTE' AND NOT EXISTS(SELECT 1 FROM public.employee_effective_grants(v_role_id) p WHERE p.key='bookings.notes.add') THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  END IF;
 ELSE
  IF NOT p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  v_actor_name := COALESCE(NULLIF(p_actor_name,''),'Owner');
 END IF;
 IF p_allow_lookup AND NOT p_owner THEN
  IF p_actor IS NULL OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 300 THEN RETURN jsonb_build_object('error','REASON_REQUIRED'); END IF;
  IF (SELECT count(*) FROM public.employee_lookup_attempts a WHERE a.actor_user_id=p_actor AND a.created_at>now()-interval '1 minute') >= 15 THEN RETURN jsonb_build_object('error','RATE_LIMIT'); END IF;
  INSERT INTO public.employee_lookup_attempts(actor_user_id) VALUES(p_actor);
 END IF;
 IF p_type='FLIGHT' THEN
  SELECT b.id,b.assigned_agent_id,b.team_id,b.created_by_staff_id,b.assignment_version INTO v_id,v_assignee,v_team,v_creator,v_version FROM public.bookings b WHERE b.deleted_at IS NULL AND (b.confirmation_code=p_reference OR b.id::text=lower(p_reference)) FOR UPDATE;
 ELSIF p_type='HOTEL' THEN
  SELECT h.id,h.assigned_agent_id,h.team_id,h.created_by_staff_id,h.assignment_version INTO v_id,v_assignee,v_team,v_creator,v_version FROM public.hotel_bookings h WHERE (h.hotel_code=p_reference OR h.id::text=lower(p_reference)) FOR UPDATE;
 ELSE
  SELECT r.id,r.assigned_agent_id,r.team_id,r.created_by_staff_id,r.assignment_version INTO v_id,v_assignee,v_team,v_creator,v_version FROM public.reservations r WHERE r.service_type='CAR' AND (r.booking_reference=p_reference OR r.id::text=lower(p_reference)) FOR UPDATE;
 END IF;
 IF v_id IS NULL THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 v_in_scope := COALESCE(p_owner OR p_scope='ALL' OR (p_scope='OWN' AND p_actor IS NOT NULL AND v_assignee=p_actor) OR (p_scope='TEAM' AND v_actor_team IS NOT NULL AND v_team=v_actor_team),false);
 v_restricted := NOT v_in_scope;
 IF v_restricted AND NOT p_allow_lookup THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF p_action='TRANSFER' THEN
  IF NOT v_in_scope OR p_expected_version IS NULL OR p_expected_version<>v_version THEN RETURN jsonb_build_object('error','STALE_OR_FORBIDDEN'); END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 300 THEN RETURN jsonb_build_object('error','REASON_REQUIRED'); END IF;
  IF p_new_agent IS NOT NULL THEN
   SELECT s.team_id INTO v_target_team FROM public.staff_users s WHERE s.id=p_new_agent AND s.status='active';
   IF NOT FOUND THEN RETURN jsonb_build_object('error','INVALID_ASSIGNEE'); END IF;
   IF NOT p_owner AND (p_scope<>'TEAM' OR v_actor_team IS NULL OR v_target_team IS DISTINCT FROM v_actor_team) THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  ELSIF NOT p_owner THEN RETURN jsonb_build_object('error','FORBIDDEN');
  END IF;
  IF v_assignee IS NOT DISTINCT FROM p_new_agent THEN RETURN jsonb_build_object('error','UNCHANGED'); END IF;
  IF p_type='FLIGHT' THEN
   UPDATE public.bookings SET assigned_agent_id=p_new_agent,team_id=v_target_team,assignment_version=v_version+1 WHERE id=v_id;
  ELSIF p_type='HOTEL' THEN
   UPDATE public.hotel_bookings SET assigned_agent_id=p_new_agent,team_id=v_target_team,assignment_version=v_version+1 WHERE id=v_id;
  ELSE
   UPDATE public.reservations SET assigned_agent_id=p_new_agent,team_id=v_target_team,assignment_version=v_version+1 WHERE id=v_id;
  END IF;
  INSERT INTO public.booking_staff_events(service_type,booking_id,event_type,actor_user_id,actor_name,previous_agent_id,new_agent_id,reason) VALUES(p_type,v_id,'REASSIGNED',p_actor,v_actor_name,v_assignee,p_new_agent,trim(p_reason));
  RETURN jsonb_build_object('reference',p_reference,'assignedAgentId',p_new_agent,'assignmentVersion',v_version+1);
 ELSIF p_action='NOTE' THEN
  IF p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 2000 THEN RETURN jsonb_build_object('error','INVALID_NOTE'); END IF;
  INSERT INTO public.booking_staff_events(service_type,booking_id,event_type,actor_user_id,actor_name,body,reason) VALUES(p_type,v_id,'NOTE_ADDED',p_actor,v_actor_name,trim(p_note),CASE WHEN v_restricted THEN trim(p_reason) END);
 ELSE
  INSERT INTO public.booking_staff_events(service_type,booking_id,event_type,actor_user_id,actor_name,reason) VALUES(p_type,v_id,CASE WHEN v_restricted THEN 'LOOKUP_OPENED' ELSE 'OPENED' END,p_actor,v_actor_name,CASE WHEN v_restricted THEN trim(p_reason) END);
 END IF;
 SELECT jsonb_build_object('id',c.id,'reference',c.reference,'serviceType',c.service_type,'status',c.status,'origin',c.origin,'destination',c.destination,'travelAt',c.travel_at,'assignedAgentId',c.assigned_agent_id,'teamId',c.team_id,'assignmentVersion',v_version,'restricted',v_restricted)
 || CASE WHEN v_restricted THEN '{}'::jsonb ELSE jsonb_build_object('customerName',c.customer_name,'total',c.total_amount,'currency',c.currency,'paymentStatus',c.payment_status,'authorizationStatus',c.authorization_status,'createdByStaffId',v_creator) END
 INTO v_summary FROM public.canonical_reservations c WHERE c.id=v_id AND c.service_type=p_type;
 SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.created_at DESC,e.id DESC),'[]'::jsonb) INTO v_events
 FROM (SELECT id,event_type,actor_name,created_at,body,reason,previous_agent_id,new_agent_id FROM public.booking_staff_events
 WHERE service_type=p_type AND booking_id=v_id AND (NOT v_restricted OR actor_user_id=p_actor)
 ORDER BY created_at DESC,id DESC LIMIT 100) e;
 RETURN jsonb_build_object('booking',v_summary,'events',v_events);
END; $$;
REVOKE ALL ON FUNCTION public.employee_booking_action(text,text,uuid,text,boolean,text,text,boolean,text,text,uuid,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.employee_booking_action(text,text,uuid,text,boolean,text,text,boolean,text,text,uuid,bigint) TO service_role;

-- Idempotency is per verified actor. The booking, initial ownership, contact,
-- adult passenger and creation event are written in a single transaction.
CREATE TABLE IF NOT EXISTS public.employee_flight_draft_requests (
 actor_user_id uuid NOT NULL REFERENCES public.staff_users(id),
 request_id uuid NOT NULL,
 booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(actor_user_id,request_id)
);
ALTER TABLE public.employee_flight_draft_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_flight_draft_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT,INSERT ON public.employee_flight_draft_requests TO service_role;
CREATE OR REPLACE FUNCTION public.employee_create_flight_draft(
 p_actor uuid,p_request uuid,p_first text,p_middle text,p_last text,p_dob date,p_email text,p_phone text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_staff public.staff_users%ROWTYPE; v_id uuid; v_ref text; v_assigned uuid;
BEGIN
 SELECT * INTO v_staff FROM public.staff_users WHERE id=p_actor AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF (SELECT count(DISTINCT p.key) FROM public.employee_effective_grants(v_staff.role_id) p WHERE p.key IN ('employee.workspace','bookings.flights.create'))<>2 THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF p_request IS NULL OR p_first IS NULL OR p_last IS NULL OR p_dob IS NULL OR p_email IS NULL OR p_phone IS NULL OR length(trim(p_first)) NOT BETWEEN 1 AND 80 OR length(trim(p_last)) NOT BETWEEN 1 AND 80 OR length(COALESCE(p_middle,''))>80 OR p_dob<date '1900-01-01' OR p_dob>current_date-interval '18 years' OR length(trim(p_email)) NOT BETWEEN 3 AND 200 OR length(trim(p_phone)) NOT BETWEEN 7 AND 35 THEN RETURN jsonb_build_object('error','INVALID_DRAFT'); END IF;
 SELECT b.id,b.confirmation_code,b.assigned_agent_id INTO v_id,v_ref,v_assigned FROM public.employee_flight_draft_requests d JOIN public.bookings b ON b.id=d.booking_id WHERE d.actor_user_id=p_actor AND d.request_id=p_request AND b.deleted_at IS NULL;
 IF FOUND THEN
  IF v_assigned IS DISTINCT FROM p_actor THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  RETURN jsonb_build_object('id',v_id,'reference',v_ref,'reused',true);
 END IF;
 -- Preserve the existing reference format and retry rare unique collisions.
 FOR attempt IN 1..8 LOOP
  v_ref:='TFS-'||extract(year from current_date)::text||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  BEGIN
   INSERT INTO public.bookings(confirmation_code,status,payment_status,total_amount,customer_price,currency,passenger_name,email,phone,assigned_agent_id,team_id,created_by_staff_id)
   VALUES(v_ref,'DRAFT','PENDING',0,0,'USD',concat_ws(' ',trim(p_first),NULLIF(trim(p_middle),''),trim(p_last)),lower(trim(p_email)),trim(p_phone),p_actor,v_staff.team_id,p_actor)
   RETURNING id INTO v_id;
   EXIT;
  EXCEPTION WHEN unique_violation THEN v_id:=NULL;
  END;
 END LOOP;
 IF v_id IS NULL THEN RAISE EXCEPTION 'could not allocate reference'; END IF;
 INSERT INTO public.travellers(booking_id,role,first_name,middle_name,last_name,date_of_birth,is_primary,passenger_sequence)
 VALUES(v_id,'adult',trim(p_first),NULLIF(trim(p_middle),''),trim(p_last),p_dob,true,1);
 INSERT INTO public.contacts(booking_id,email,phone_number) VALUES(v_id,lower(trim(p_email)),trim(p_phone));
 INSERT INTO public.employee_flight_draft_requests(actor_user_id,request_id,booking_id) VALUES(p_actor,p_request,v_id);
 INSERT INTO public.booking_staff_events(service_type,booking_id,event_type,actor_user_id,actor_name,new_agent_id)
 VALUES('FLIGHT',v_id,'CREATED',p_actor,v_staff.name,p_actor);
 RETURN jsonb_build_object('id',v_id,'reference',v_ref,'reused',false);
END; $$;
REVOKE ALL ON FUNCTION public.employee_create_flight_draft(uuid,uuid,text,text,text,date,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.employee_create_flight_draft(uuid,uuid,text,text,text,date,text,text) TO service_role;

-- Separate pilot roles; no existing account or role is changed.
INSERT INTO public.staff_roles(key,name,description,is_system) VALUES
 ('employee_pilot_agent','Pilot Sales Agent','Private booking workspace',false),
 ('employee_pilot_support','Pilot Support Agent','Controlled support lookup',false),
 ('employee_pilot_manager','Pilot Team Manager','Team booking workspace',false)
ON CONFLICT(key) DO NOTHING;
INSERT INTO public.role_permissions(role_id,permission_id,data_scope)
SELECT r.id,p.id,CASE WHEN r.key='employee_pilot_manager' AND p.key IN ('bookings.flights.view','bookings.hotels.view','bookings.cars.view') THEN 'TEAM' ELSE 'OWN' END
FROM public.staff_roles r CROSS JOIN public.permissions p
WHERE r.key IN ('employee_pilot_agent','employee_pilot_support','employee_pilot_manager')
AND (p.key IN ('employee.workspace','bookings.flights.view','bookings.hotels.view','bookings.cars.view','bookings.lookup_exact','bookings.notes.add') OR (r.key='employee_pilot_agent' AND p.key='bookings.flights.create'))
ON CONFLICT(role_id,permission_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.employee_admin_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),actor_user_id uuid REFERENCES public.staff_users(id),actor_name text NOT NULL,entity_id uuid NOT NULL,action text NOT NULL,changes jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE public.employee_admin_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_admin_events FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.employee_admin_events TO service_role;

CREATE OR REPLACE FUNCTION public.employee_manage_pilot(p_actor uuid,p_actor_name text,p_action text,p_id uuid,p_value jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_key text; v_old text; v_name text; v_allowed boolean; v_before jsonb;
BEGIN
 IF p_actor IS NOT NULL THEN
 SELECT s.name,(s.status='active' AND r.key='owner') INTO v_name,v_allowed FROM public.staff_users s JOIN public.staff_roles r ON r.id=s.role_id WHERE s.id=p_actor FOR UPDATE OF s;
 IF NOT COALESCE(v_allowed,false) THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 ELSE v_name:=COALESCE(NULLIF(p_actor_name,''),'Owner'); END IF;
 IF p_action='GRANTS' THEN
 SELECT key INTO v_key FROM public.staff_roles WHERE id=p_id FOR UPDATE;
 IF v_key IS NULL OR v_key NOT IN ('employee_pilot_agent','employee_pilot_support','employee_pilot_manager') THEN RETURN jsonb_build_object('error','PROTECTED_ROLE'); END IF;
 IF p_value IS NULL OR jsonb_typeof(p_value)<>'array' THEN RETURN jsonb_build_object('error','INVALID_GRANTS'); END IF;
 IF jsonb_array_length(p_value)>7 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_value) g WHERE NOT COALESCE(g->>'key' IN ('employee.workspace','bookings.flights.view','bookings.hotels.view','bookings.cars.view','bookings.flights.create','bookings.lookup_exact','bookings.notes.add') AND (g->>'scope'='OWN' OR (g->>'scope'='TEAM' AND g->>'key' IN ('bookings.flights.view','bookings.hotels.view','bookings.cars.view'))),false)) OR (SELECT count(DISTINCT g->>'key') FROM jsonb_array_elements(p_value) g)<>jsonb_array_length(p_value) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_value) g WHERE g->>'key'='employee.workspace') OR (EXISTS(SELECT 1 FROM jsonb_array_elements(p_value) g WHERE g->>'key'='bookings.flights.create') AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_value) g WHERE g->>'key'='bookings.flights.view')) THEN RETURN jsonb_build_object('error','INVALID_GRANTS'); END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('key',key,'scope',data_scope)),'[]'::jsonb) INTO v_before FROM public.employee_effective_grants(p_id);
 INSERT INTO public.employee_role_overrides(role_id,grants) VALUES(p_id,p_value) ON CONFLICT(role_id) DO UPDATE SET grants=EXCLUDED.grants;
 INSERT INTO public.employee_admin_events(actor_user_id,actor_name,entity_id,action,changes) VALUES(p_actor,v_name,p_id,'ROLE_GRANTS_CHANGED',jsonb_build_object('before',v_before,'after',p_value));
 RETURN jsonb_build_object('grants',p_value);
 ELSIF p_action='STATUS' THEN
 IF p_value->>'status' IS NULL OR p_value->>'status' NOT IN ('active','inactive','suspended') THEN RETURN jsonb_build_object('error','INVALID_STATUS'); END IF;
 SELECT r.key,s.status INTO v_key,v_old FROM public.staff_users s JOIN public.staff_roles r ON r.id=s.role_id WHERE s.id=p_id FOR UPDATE OF s;
 IF v_key IS NULL OR v_key NOT IN ('employee_pilot_agent','employee_pilot_support','employee_pilot_manager') THEN RETURN jsonb_build_object('error','PROTECTED_ACCOUNT'); END IF;
 IF v_old IS DISTINCT FROM p_value->>'status' THEN
 UPDATE public.staff_users SET status=p_value->>'status',employee_session_version=employee_session_version+1,updated_at=now() WHERE id=p_id;
 INSERT INTO public.employee_admin_events(actor_user_id,actor_name,entity_id,action,changes) VALUES(p_actor,v_name,p_id,'STAFF_STATUS_CHANGED',jsonb_build_object('before',v_old,'after',p_value->>'status'));
 END IF;
 RETURN jsonb_build_object('id',p_id,'status',p_value->>'status');
 END IF;
 RETURN jsonb_build_object('error','INVALID_ACTION');
END $$;
REVOKE ALL ON FUNCTION public.employee_manage_pilot(uuid,text,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.employee_manage_pilot(uuid,text,text,uuid,jsonb) TO service_role;

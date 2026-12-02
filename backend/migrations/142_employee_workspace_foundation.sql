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
REVOKE ALL ON public.booking_staff_events FROM PUBLIC, anon, authenticated;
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
CREATE OR REPLACE FUNCTION public.employee_booking_action(
 p_type text,p_reference text,p_actor uuid,p_actor_name text,p_owner boolean,
 p_scope text,p_action text,p_allow_lookup boolean,p_reason text,p_note text,
 p_new_agent uuid,p_expected_version bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
 v_id uuid; v_assignee uuid; v_team uuid; v_creator uuid; v_version bigint;
 v_actor_team uuid; v_actor_name text; v_target_team uuid; v_in_scope boolean;
 v_restricted boolean; v_events jsonb; v_summary jsonb; v_active boolean;
BEGIN
 IF p_action NOT IN ('OPEN','NOTE','TRANSFER') OR p_type NOT IN ('FLIGHT','HOTEL','CAR') THEN RAISE EXCEPTION 'invalid action' USING ERRCODE='22023'; END IF;
 IF p_actor IS NOT NULL THEN
  SELECT s.team_id,s.name,(s.status='active') INTO v_actor_team,v_actor_name,v_active FROM public.staff_users s WHERE s.id=p_actor FOR UPDATE;
  IF NOT COALESCE(v_active,false) THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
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
  SELECT b.id,b.assigned_agent_id,b.team_id,b.created_by_staff_id,b.assignment_version INTO v_id,v_assignee,v_team,v_creator,v_version FROM public.bookings b WHERE b.deleted_at IS NULL AND b.confirmation_code=p_reference FOR UPDATE;
 ELSIF p_type='HOTEL' THEN
  SELECT h.id,h.assigned_agent_id,h.team_id,h.created_by_staff_id,h.assignment_version INTO v_id,v_assignee,v_team,v_creator,v_version FROM public.hotel_bookings h WHERE h.hotel_code=p_reference FOR UPDATE;
 ELSE
  SELECT r.id,r.assigned_agent_id,r.team_id,r.created_by_staff_id,r.assignment_version INTO v_id,v_assignee,v_team,v_creator,v_version FROM public.reservations r WHERE r.service_type='CAR' AND r.booking_reference=p_reference FOR UPDATE;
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

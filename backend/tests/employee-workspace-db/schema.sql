-- Synthetic minimal schema based on existing migration contracts. No production records.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE TABLE public.teams(id uuid PRIMARY KEY,name text);
CREATE TABLE public.staff_roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),key text NOT NULL UNIQUE,name text,description text,is_system boolean DEFAULT true);
CREATE TABLE public.staff_users(id uuid PRIMARY KEY,name text NOT NULL,role_id uuid REFERENCES public.staff_roles(id),team_id uuid REFERENCES public.teams(id),status text,updated_at timestamptz DEFAULT now());
CREATE TABLE public.permissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),key text UNIQUE NOT NULL,description text);
CREATE TABLE public.role_permissions(role_id uuid REFERENCES public.staff_roles(id),permission_id uuid REFERENCES public.permissions(id),data_scope text,PRIMARY KEY(role_id,permission_id));
CREATE TABLE public.bookings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),confirmation_code text UNIQUE NOT NULL,status text,payment_status text,total_amount numeric,customer_price numeric,currency text,passenger_name text,email text,phone text,assigned_agent_id uuid REFERENCES public.staff_users(id),team_id uuid REFERENCES public.teams(id),deleted_at timestamptz,created_at timestamptz DEFAULT now());
CREATE TABLE public.hotel_bookings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),hotel_code text UNIQUE NOT NULL,assigned_agent_id uuid REFERENCES public.staff_users(id),team_id uuid REFERENCES public.teams(id),created_at timestamptz DEFAULT now());
CREATE TABLE public.reservations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_reference text UNIQUE NOT NULL,service_type text,assigned_agent_id uuid REFERENCES public.staff_users(id),team_id uuid REFERENCES public.teams(id),created_at timestamptz DEFAULT now());
CREATE TABLE public.travellers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid REFERENCES public.bookings(id),role text,first_name text,middle_name text,last_name text,date_of_birth date,is_primary boolean,passenger_sequence integer);
CREATE TABLE public.contacts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),booking_id uuid REFERENCES public.bookings(id),email text,phone_number text);
CREATE VIEW public.canonical_reservations WITH (security_invoker=true) AS
 SELECT id,confirmation_code AS reference,'FLIGHT'::text AS service_type,status,'JFK'::text AS origin,'LHR'::text AS destination,NULL::timestamptz AS travel_at,assigned_agent_id,team_id,passenger_name AS customer_name,total_amount,currency,payment_status,NULL::text AS authorization_status,created_at FROM public.bookings WHERE deleted_at IS NULL
 UNION ALL SELECT id,hotel_code,'HOTEL','REQUESTED','NYC','NYC',NULL,assigned_agent_id,team_id,'Hotel customer',0,'USD','PENDING',NULL,created_at FROM public.hotel_bookings
 UNION ALL SELECT id,booking_reference,'CAR','DRAFT','NYC','NYC',NULL,assigned_agent_id,team_id,'Car customer',0,'USD','PENDING','NONE',created_at FROM public.reservations WHERE service_type='CAR';
GRANT USAGE ON SCHEMA public TO service_role,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON ALL TABLES IN SCHEMA public TO service_role;
INSERT INTO public.teams VALUES('00000000-0000-4000-8000-000000000010','Team 1'),('00000000-0000-4000-8000-000000000011','Team 2');
INSERT INTO public.staff_roles(id,key,name) VALUES('00000000-0000-4000-8000-000000000020','owner','Owner'),('00000000-0000-4000-8000-000000000021','sales_agent','Agent');
INSERT INTO public.staff_users(id,name,role_id,team_id,status) VALUES
 ('00000000-0000-4000-8000-000000000001','Agent A','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000010','active'),
 ('00000000-0000-4000-8000-000000000002','Agent B','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000010','active'),
 ('00000000-0000-4000-8000-000000000003','Agent C','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000011','active'),
 ('00000000-0000-4000-8000-000000000004','Suspended agent','00000000-0000-4000-8000-000000000021',NULL,'suspended');
INSERT INTO public.permissions(key,description) VALUES ('bookings.flights.create','Create'),('bookings.flights.view','View'),('bookings.hotels.view','View'),('bookings.cars.view','View');

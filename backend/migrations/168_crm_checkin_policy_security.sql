-- Correct airline policy grants for databases that applied 167 before its grant-list amendment.
begin;
alter table public.crm_checkin_airline_policies enable row level security;
revoke all on table public.crm_checkin_airline_policies from public,anon,authenticated;
grant select,insert,update,delete on table public.crm_checkin_airline_policies to service_role;
commit;

-- ALLOW_DESTRUCTIVE_MIGRATION: Replace only the existing kind check with a wider constraint; no rows or columns removed.
begin;
alter table public.customer_service_emails add constraint customer_service_emails_kind_v2_check check(kind in ('feedback','refund','manual'));
alter table public.customer_service_emails drop constraint customer_service_emails_kind_check;
commit;

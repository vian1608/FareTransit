-- Private, service-role-only files for queued customer announcements.
begin;
alter table public.announcement_campaigns
 add column if not exists attachments jsonb not null default '[]'::jsonb;
alter table public.announcement_campaigns
 add constraint announcement_attachments_manifest_is_array check (jsonb_typeof(attachments)='array');
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('customer-email-attachments','customer-email-attachments',false,4194304,
 array['application/pdf','image/jpeg','image/png','text/plain','text/csv'])
 on conflict(id) do nothing;
update storage.buckets
 set public=false,file_size_limit=4194304,
 allowed_mime_types=array['application/pdf','image/jpeg','image/png','text/plain','text/csv']
 where id='customer-email-attachments';
commit;

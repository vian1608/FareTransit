-- Provision the scheduling mechanism without storing secrets in Git.
begin;
create extension if not exists pg_net with schema extensions;
-- The cron command contains only a Vault secret name, never the credential.
select cron.schedule('travel-reminders-quarter-hour','*/15 * * * *',$$
 select net.http_post(url:='https://www.faretransit.com/api/internal/travel-reminders/run',
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||decrypted_secret),
 body:='{}'::jsonb,timeout_milliseconds:=120000)
 from vault.decrypted_secrets where name='ft_travel_reminder_cron_secret'
$$);
-- Keep inactive until the deployment and dedicated credentials have been verified.
select cron.alter_job(job_id:=(select jobid from cron.job where jobname='travel-reminders-quarter-hour'),active:=false);
commit;
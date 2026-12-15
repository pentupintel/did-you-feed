-- Build 128: daily purge of barns closed through account deletion more than 90 days ago.
-- NOT RUN. Run it in the SQL editor only after Caroline approves, and only after:
--   1. migrations 20261215150000 and 20261215160000 are applied,
--   2. the purge-deleted-accounts edge function is deployed,
--   3. the CRON_SECRET function secret and the vault secret dyf_cron_secret already exist (same ones the who-fed job uses).
-- Replace only YOUR_PROJECT_REF. This sends no service role key.
-- Runs at 08:15 UTC every day (3:15 AM Eastern in winter). The function only COUNTS what is due until the function secret
-- PURGE_ENABLED is set to true, so scheduling this is safe on its own.

do $$
begin
  perform cron.unschedule('did-you-feed-purge-deleted');
exception
  when others then null;
end $$;

select cron.schedule(
  'did-you-feed-purge-deleted',
  '15 8 * * *',
  $$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/purge-deleted-accounts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'dyf_cron_secret'
        limit 1
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

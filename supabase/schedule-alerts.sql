-- WHO FED?? every five minutes.
-- Run this in the SQL editor after dispatch-alerts is deployed.
-- Enable pg_cron, pg_net, and Vault first.
-- Store the same value as the function secret CRON_SECRET. Do not put it in this file:
--   select vault.create_secret('paste-the-CRON_SECRET-value', 'dyf_cron_secret', 'dispatch-alerts');
-- Replace only the project URL below. This schedule sends no service role key.

do $$
begin
  perform cron.unschedule('did-you-feed-who-fed');
exception
  when others then null;
end $$;

select cron.schedule(
  'did-you-feed-who-fed',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/dispatch-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'dyf_cron_secret'
        limit 1
      )
    ),
    body := '{}'::jsonb
  );
  $$
);

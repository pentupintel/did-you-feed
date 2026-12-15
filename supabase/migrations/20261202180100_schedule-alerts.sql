-- Run this only after the edge function is deployed.
-- Replace the two placeholders. Do not commit the service role key.
-- Dashboard: Database → Extensions → enable pg_cron and pg_net first.

select cron.schedule(
  'did-you-feed-who-fed',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/dispatch-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer YOUR_SERVICE_ROLE_KEY'
    ),
    body := '{}'::jsonb
  );
  $$
);

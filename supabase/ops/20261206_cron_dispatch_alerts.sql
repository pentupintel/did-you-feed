-- Not applied. Gives the existing did-you-feed-who-fed job a 30 second HTTP timeout.
-- The schedule stays every five minutes. Headers and the cron secret stay whatever
-- job 1 already uses. This reads cron.job and does not print the command.

do $$
declare
  cmd text;
  updated text;
  job_name text;
begin
  select command, jobname into cmd, job_name
  from cron.job
  where jobid = 1;

  if cmd is null then
    raise exception 'cron job 1 was not found';
  end if;
  if job_name is distinct from 'did-you-feed-who-fed' then
    raise exception 'cron job 1 is not did-you-feed-who-fed';
  end if;

  if cmd ilike '%timeout_milliseconds%' then
    updated := regexp_replace(cmd, 'timeout_milliseconds\s*:=\s*\d+', 'timeout_milliseconds := 30000', 'gi');
  elsif position('body := ''{}''::jsonb' in cmd) > 0 then
    updated := replace(cmd, 'body := ''{}''::jsonb', 'body := ''{}''::jsonb, timeout_milliseconds := 30000');
  elsif position('body:=''{}''::jsonb' in cmd) > 0 then
    updated := replace(cmd, 'body:=''{}''::jsonb', 'body:=''{}''::jsonb, timeout_milliseconds := 30000');
  else
    raise exception 'Could not add timeout_milliseconds without changing the headers.';
  end if;

  perform cron.alter_job(job_id := 1, command := updated);
end $$;

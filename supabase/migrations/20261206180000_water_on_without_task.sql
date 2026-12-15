-- Water on starts a hose reminder with no chore.
-- Not applied from the app. Paste into the SQL editor. Safe to run again.
-- Do not re-run 20261205180000_water_troughs.sql or 20261205234500_invites_never_expire.sql.

alter table public.water_reminders
  alter column task_id drop not null;

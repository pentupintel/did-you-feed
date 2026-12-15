-- Who turned the water off. The phone already stores who turned it on.
-- Not applied from the app. Paste into the SQL editor. Safe to run again.

alter table public.water_reminders
  add column if not exists answered_by text;

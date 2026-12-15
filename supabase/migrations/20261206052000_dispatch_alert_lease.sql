-- A claim is not a successful push. dispatch-alerts leases a row, then sets sent only after webpush.
-- Not applied from the app. Paste this when deploying dispatch-alerts. Safe to run again.
-- alert_marks already has sent and last_at, so it does not need a new column.

alter table public.water_reminders
  add column if not exists claimed_at timestamptz;

alter table public.water_reminders
  add column if not exists push_attempts integer not null default 0;

alter table public.tasks
  add column if not exists nudge_claimed_at timestamptz;

alter table public.tasks
  add column if not exists nudge_attempts integer not null default 0;

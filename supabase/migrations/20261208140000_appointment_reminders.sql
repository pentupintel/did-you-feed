-- Appointment reminders. Paste once. Not run from the app.
-- events.remind turns the barn-wide notices off for one appointment. Missing means on.
-- event_alert_marks records each send. A new date or time does not match the old row, so it can send again.
-- Does not change the five-minute cron.

alter table public.events
  add column if not exists remind boolean not null default true;

create table if not exists public.event_alert_marks (
  id text primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  event_id uuid not null,
  kind text not null check (kind in ('3day', '24hour')),
  event_date date not null,
  event_time text not null default '',
  sent_at timestamptz not null default now()
);

create unique index if not exists event_alert_marks_once
  on public.event_alert_marks (barn_id, event_id, kind, event_date, event_time);

alter table public.event_alert_marks enable row level security;
alter table public.event_alert_marks force row level security;

revoke all on table public.event_alert_marks from public;
revoke all on table public.event_alert_marks from anon;
revoke all on table public.event_alert_marks from authenticated;

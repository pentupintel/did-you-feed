-- Did You Feed? alert dispatch.
-- Paste this whole file into the SQL editor. Safe to run again.
-- Adds the barn clock, the moment alerts turned on, and one row per WHO FED?? send.
-- No secrets in this file.

alter table public.barns
  add column if not exists timezone text;

update public.barns
set timezone = 'America/New_York'
where timezone is null or btrim(timezone) = '';

alter table public.barns
  alter column timezone set default 'America/New_York';

alter table public.barns
  alter column timezone set not null;

alter table public.barns
  add column if not exists alerts_enabled_at timestamptz;

update public.barns
set alerts_enabled_at = now()
where alerts_enabled_at is null;

alter table public.barns
  alter column alerts_enabled_at set default now();

alter table public.barns
  alter column alerts_enabled_at set not null;

alter table public.barns
  add column if not exists deleted_at timestamptz;

alter table public.alert_marks
  add column if not exists task_id uuid;

alter table public.alert_marks
  add column if not exists occurrence_date date;

alter table public.alert_marks
  add column if not exists alert_number smallint;

do $$
begin
  alter table public.alert_marks
    add constraint alert_marks_number
    check (alert_number is null or alert_number in (1, 2));
exception
  when duplicate_object then null;
end $$;

create unique index if not exists alert_marks_once
  on public.alert_marks (barn_id, task_id, occurrence_date, alert_number);

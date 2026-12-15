-- 15-minute "did you turn the water off?" reminder.
-- Paste once into the SQL editor. Safe to run again. This file is not run from the app.
-- Trough and bucket chores are added by hand. This file does not create them.
-- A removed chore is left removed. The phone cannot delete reminder rows.

create table if not exists public.water_reminders (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  task_id uuid not null,
  occurrence_date date not null,
  due_at timestamptz not null,
  step integer not null default 1 check (step >= 1 and step <= 4),
  sent_at timestamptz,
  answered_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.water_reminders enable row level security;
alter table public.water_reminders force row level security;

revoke all on table public.water_reminders from public;
revoke all on table public.water_reminders from anon;
revoke all on table public.water_reminders from authenticated;
grant select, insert, update on table public.water_reminders to authenticated;
revoke delete on table public.water_reminders from authenticated;

drop policy if exists water_reminders_read on public.water_reminders;
create policy water_reminders_read on public.water_reminders
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists water_reminders_insert on public.water_reminders;
create policy water_reminders_insert on public.water_reminders
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.is_member(barn_id)
    and not public.barn_is_paused(barn_id)
  );

drop policy if exists water_reminders_update on public.water_reminders;
create policy water_reminders_update on public.water_reminders
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and not public.barn_is_paused(barn_id));

drop trigger if exists water_reminders_reject_paused on public.water_reminders;
create trigger water_reminders_reject_paused
  before insert or update on public.water_reminders
  for each row execute function public.reject_paused_write();

create index if not exists water_reminders_due
  on public.water_reminders (due_at)
  where sent_at is null and deleted_at is null and answered_at is null;

create or replace function public.cancel_water_reminders(p_task_id uuid, p_date date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  bid uuid;
begin
  select barn_id into bid from public.tasks where id = p_task_id;
  if bid is null or not public.is_member(bid) then
    raise exception 'not allowed';
  end if;
  update public.water_reminders
  set deleted_at = now()
  where task_id = p_task_id
    and occurrence_date = p_date
    and deleted_at is null
    and answered_at is null;
end;
$$;

revoke all on function public.cancel_water_reminders(uuid, date) from public;
grant execute on function public.cancel_water_reminders(uuid, date) to authenticated;

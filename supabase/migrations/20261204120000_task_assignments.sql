-- Assign a chore to someone. Paste once into the SQL editor. Safe to run again.
-- assignee columns are the usual person (every time).
-- task_assignments is one day (task_id + date): person, time, and notes.
-- Rows are never hard-deleted. Only the barn owner may write them.

alter table public.tasks add column if not exists assignee_person_id uuid;
alter table public.tasks add column if not exists assignee_name text;

create table if not exists public.task_assignments (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  task_id uuid not null,
  date date not null,
  person_id uuid,
  assignee_name text,
  time text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  device_id text
);

create unique index if not exists task_assignments_one_live_day
  on public.task_assignments (task_id, date)
  where deleted_at is null;

alter table public.task_assignments enable row level security;

drop policy if exists task_assignments_read on public.task_assignments;
create policy task_assignments_read on public.task_assignments
  for select to authenticated
  using (public.is_member(barn_id));

drop policy if exists task_assignments_owner_insert on public.task_assignments;
create policy task_assignments_owner_insert on public.task_assignments
  for insert to authenticated
  with check (public.is_owner(barn_id));

drop policy if exists task_assignments_owner_update on public.task_assignments;
create policy task_assignments_owner_update on public.task_assignments
  for update to authenticated
  using (public.is_owner(barn_id))
  with check (public.is_owner(barn_id));

grant select, insert, update on table public.task_assignments to authenticated;
revoke delete on table public.task_assignments from authenticated;

create or replace function public.guard_task_edit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner(new.barn_id) then
    return new;
  end if;
  if new.title is distinct from old.title
     or new.time is distinct from old.time
     or new.notes is distinct from old.notes
     or new.horse_ids is distinct from old.horse_ids
     or new.assignee_person_id is distinct from old.assignee_person_id
     or new.assignee_name is distinct from old.assignee_name then
    raise exception 'Only the barn owner can edit or assign this task';
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_guard_edit on public.tasks;
create trigger tasks_guard_edit
  before update on public.tasks
  for each row
  execute function public.guard_task_edit();

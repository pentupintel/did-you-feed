-- Soft-delete a task. Paste once into the SQL editor. Safe to run again.
-- deleted_at was already on tasks. deleted_by records who hid it.
-- created_by is the family member who added it. skip_dates hides one day of a repeat.
-- Rows are never deleted. Completions stay.

alter table public.tasks add column if not exists deleted_by uuid;
alter table public.tasks add column if not exists created_by uuid;
alter table public.tasks add column if not exists skip_dates date[] not null default '{}';

create or replace function public.guard_task_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if public.is_owner(new.barn_id) or (new.created_by is not null and new.created_by = auth.uid()) then
    return new;
  end if;
  if new.deleted_at is distinct from old.deleted_at
     or new.deleted_by is distinct from old.deleted_by
     or new.end_date is distinct from old.end_date
     or new.skip_dates is distinct from old.skip_dates then
    raise exception 'Only the owner or the person who added this task can delete it';
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_guard_delete on public.tasks;
create trigger tasks_guard_delete
  before update on public.tasks
  for each row
  execute function public.guard_task_delete();

drop policy if exists tasks_member_update on public.tasks;
create policy tasks_member_update on public.tasks
  for update to authenticated
  using (public.is_member(barn_id))
  with check (
    public.is_member(barn_id)
    and (
      deleted_at is null
      or public.is_owner(barn_id)
      or created_by = auth.uid()
    )
  );

revoke delete on table public.tasks from authenticated;

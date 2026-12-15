-- Only the barn owner can hide or delete. Helpers can still add and edit.
-- Paste once into the SQL editor. Not run from the app. Safe to run again.
-- Rows are still soft-deleted. There is no DELETE grant.

create or replace function public.guard_task_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner(new.barn_id) then
    return new;
  end if;
  if new.deleted_at is distinct from old.deleted_at
     or new.deleted_by is distinct from old.deleted_by
     or new.end_date is distinct from old.end_date
     or new.skip_dates is distinct from old.skip_dates then
    raise exception 'Only the barn owner can delete that';
  end if;
  return new;
end;
$$;

drop policy if exists tasks_member_update on public.tasks;
create policy tasks_member_update on public.tasks
  for update to authenticated
  using (public.is_member(barn_id))
  with check (
    public.is_member(barn_id)
    and (deleted_at is null or public.is_owner(barn_id))
  );

create or replace function public.reject_helper_soft_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner(new.barn_id) then
    return new;
  end if;
  if new.deleted_at is distinct from old.deleted_at then
    raise exception 'Only the barn owner can delete that';
  end if;
  return new;
end;
$$;

create or replace function public.reject_helper_animal_hide()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner(new.barn_id) then
    return new;
  end if;
  if new.deleted_at is distinct from old.deleted_at
     or new.archived is distinct from old.archived then
    raise exception 'Only the barn owner can delete that';
  end if;
  return new;
end;
$$;

drop trigger if exists animals_owner_delete on public.animals;
create trigger animals_owner_delete
  before update on public.animals
  for each row execute function public.reject_helper_animal_hide();

drop trigger if exists events_owner_delete on public.events;
create trigger events_owner_delete
  before update on public.events
  for each row execute function public.reject_helper_soft_delete();

drop trigger if exists chips_owner_delete on public.chips;
create trigger chips_owner_delete
  before update on public.chips
  for each row execute function public.reject_helper_soft_delete();

drop trigger if exists people_owner_delete on public.people;
create trigger people_owner_delete
  before update on public.people
  for each row execute function public.reject_helper_soft_delete();

drop trigger if exists feed_lines_owner_delete on public.feed_lines;
create trigger feed_lines_owner_delete
  before update on public.feed_lines
  for each row execute function public.reject_helper_soft_delete();

drop trigger if exists rides_owner_delete on public.rides;
create trigger rides_owner_delete
  before update on public.rides
  for each row execute function public.reject_helper_soft_delete();

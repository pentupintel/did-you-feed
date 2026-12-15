-- Care layout. Additive only. Existing rows are not updated, deleted, or re-stamped.
-- New columns are nullable and have no default, so build 105 and build 106 can still insert.
-- Not applied from the app. Paste into the SQL editor after 20261210140000_safe_care.sql.
-- Do not re-run 20261205180000_water_troughs.sql or 20261205234500_invites_never_expire.sql.

alter table public.animals add column if not exists stall text;
alter table public.animals add column if not exists turnout text;
alter table public.members add column if not exists co_owner boolean;
alter table public.rides add column if not exists note text;

create table if not exists public.animal_gear (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  horse_id uuid not null,
  gear_type text,
  name text,
  color text,
  when_to_use text,
  where_stored text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  device_id text
);

create table if not exists public.meal_items (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  horse_id uuid not null,
  task_id uuid,
  line_id uuid,
  name text,
  amount text,
  unit text,
  prep text,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  device_id text
);

alter table public.animal_gear enable row level security;
alter table public.meal_items enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where policyname = 'animal_gear_member' and tablename = 'animal_gear') then
    create policy animal_gear_member on public.animal_gear
      for all to authenticated
      using (public.is_member(barn_id))
      with check (public.is_member(barn_id));
  end if;
  if not exists (select 1 from pg_policies where policyname = 'meal_items_member' and tablename = 'meal_items') then
    create policy meal_items_member on public.meal_items
      for all to authenticated
      using (public.is_member(barn_id))
      with check (public.is_member(barn_id));
  end if;
end $$;

grant select, insert, update on public.animal_gear to authenticated;
grant select, insert, update on public.meal_items to authenticated;

-- A co-owner may change care. Billing and set_member_access stay with the primary owner.
create or replace function public.is_co_owner(bid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
    where barn_id = bid
      and user_id = auth.uid()
      and removed_at is null
      and co_owner is true
  );
$$;

revoke all on function public.is_co_owner(uuid) from public;
revoke all on function public.is_co_owner(uuid) from anon;
grant execute on function public.is_co_owner(uuid) to authenticated;

-- Same care lock as release 1, plus a co-owner. A helper may change only photo_path.
create or replace function public.reject_member_care_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  bid uuid;
begin
  if auth.uid() is null then
    return new;
  end if;
  bid := new.barn_id;
  if public.is_owner(bid) or public.is_co_owner(bid) then
    return new;
  end if;
  if exists (
    select 1 from public.barns
    where id = bid and owner_id = auth.uid()
  ) then
    return new;
  end if;
  -- photo_path exists only on animals. Do not read it for the other tables.
  if tg_table_name = 'animals' then
    if tg_op = 'UPDATE'
       and new.photo_path is distinct from old.photo_path
       and new.id is not distinct from old.id
       and new.barn_id is not distinct from old.barn_id
       and new.name is not distinct from old.name
       and new.color is not distinct from old.color
       and new.notes is not distinct from old.notes
       and new.feed is not distinct from old.feed
       and new.supplements is not distinct from old.supplements
       and new.archived is not distinct from old.archived
       and new.deleted_at is not distinct from old.deleted_at
       and new.created_at is not distinct from old.created_at
       and new.type is not distinct from old.type
       and new.type_label is not distinct from old.type_label
       and new.flock_count is not distinct from old.flock_count
       and new.vet_name is not distinct from old.vet_name
       and new.vet_phone is not distinct from old.vet_phone
       and new.farrier_name is not distinct from old.farrier_name
       and new.farrier_phone is not distinct from old.farrier_phone
       and new.dentist_name is not distinct from old.dentist_name
       and new.dentist_phone is not distinct from old.dentist_phone
       and new.feed_by_time is not distinct from old.feed_by_time
       and new.sitter_notes is not distinct from old.sitter_notes
       and new.stall is not distinct from old.stall
       and new.turnout is not distinct from old.turnout
    then
      return new;
    end if;
  end if;
  raise exception 'Only the barn owner can change animal care';
end;
$$;

revoke all on function public.reject_member_care_write() from public;
revoke all on function public.reject_member_care_write() from anon;
revoke all on function public.reject_member_care_write() from authenticated;

create or replace function public.reject_member_feeding_task()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  locked boolean := new.kind = 'feeding';
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.kind = 'feeding' then
    locked := true;
  end if;
  if not locked then
    return new;
  end if;
  if public.is_owner(new.barn_id) or public.is_co_owner(new.barn_id) then
    return new;
  end if;
  raise exception 'Only the barn owner can change a feeding';
end;
$$;

revoke all on function public.reject_member_feeding_task() from public;
revoke all on function public.reject_member_feeding_task() from anon;
revoke all on function public.reject_member_feeding_task() from authenticated;

do $$
begin
  if to_regclass('public.animal_gear') is not null
     and not exists (
       select 1 from pg_trigger
       where tgname = 'animal_gear_owner_care' and tgrelid = 'public.animal_gear'::regclass
     ) then
    create trigger animal_gear_owner_care
      before insert or update on public.animal_gear
      for each row execute function public.reject_member_care_write();
  end if;
  if to_regclass('public.meal_items') is not null
     and not exists (
       select 1 from pg_trigger
       where tgname = 'meal_items_owner_care' and tgrelid = 'public.meal_items'::regclass
     ) then
    create trigger meal_items_owner_care
      before insert or update on public.meal_items
      for each row execute function public.reject_member_care_write();
  end if;
  if to_regclass('public.tasks') is not null
     and not exists (
       select 1 from pg_trigger
       where tgname = 'tasks_owner_feeding' and tgrelid = 'public.tasks'::regclass
     ) then
    create trigger tasks_owner_feeding
      before insert or update on public.tasks
      for each row execute function public.reject_member_feeding_task();
  end if;
end $$;

-- The owner changes one person's access. This does not rewrite the barn.
create or replace function public.set_member_access(
  p_member uuid,
  p_role text,
  p_ends timestamptz,
  p_co_owner boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  row public.members%rowtype;
begin
  select * into row from public.members where id = p_member;
  if row.id is null then
    raise exception 'That person is not in the barn';
  end if;
  if not public.is_owner(row.barn_id) then
    raise exception 'Only the barn owner can change access';
  end if;
  if exists (
    select 1 from public.barns
    where id = row.barn_id and owner_id = row.user_id
  ) then
    raise exception 'The barn owner stays the owner';
  end if;
  if p_role is not null and p_role not in ('helper', 'sitter') then
    raise exception 'Choose helper or sitter';
  end if;
  update public.members
    set role = coalesce(p_role, row.role),
        ends_at = p_ends,
        co_owner = p_co_owner
    where id = row.id;
end;
$$;

revoke all on function public.set_member_access(uuid, text, timestamptz, boolean) from public;
revoke all on function public.set_member_access(uuid, text, timestamptz, boolean) from anon;
grant execute on function public.set_member_access(uuid, text, timestamptz, boolean) to authenticated;

-- Co-owners may archive or delete care rows. set_member_access above stays is_owner only.
create or replace function public.guard_task_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner(new.barn_id) or public.is_co_owner(new.barn_id) then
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

create or replace function public.reject_helper_soft_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner(new.barn_id) or public.is_co_owner(new.barn_id) then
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
  if auth.uid() is null or public.is_owner(new.barn_id) or public.is_co_owner(new.barn_id) then
    return new;
  end if;
  if new.deleted_at is distinct from old.deleted_at
     or new.archived is distinct from old.archived then
    raise exception 'Only the barn owner can delete that';
  end if;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where policyname = 'tasks_co_owner_update' and tablename = 'tasks'
  ) then
    create policy tasks_co_owner_update on public.tasks
      for update to authenticated
      using (public.is_co_owner(barn_id))
      with check (public.is_co_owner(barn_id));
  end if;
end $$;

-- Co-owners may edit a chore's time, title, and notes, and may assign it.
-- Helpers still cannot change those fields. Feeding rules stay on reject_member_feeding_task.
create or replace function public.guard_task_edit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner(new.barn_id) or public.is_co_owner(new.barn_id) then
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

-- A co-owner may turn the water question off, and may delete a ride they did not log.
-- created_at stays put. updated_at may stay or move forward with that water change.
-- Other barn columns stay with the primary owner.
create or replace function public.guard_barn_co_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner(new.id) then
    return new;
  end if;
  if public.is_co_owner(new.id)
     and new.ask_water_checked is distinct from old.ask_water_checked
     and new.name is not distinct from old.name
     and new.owner_id is not distinct from old.owner_id
     and new.plan is not distinct from old.plan
     and new.subscription_status is not distinct from old.subscription_status
     and new.timezone is not distinct from old.timezone
     and new.alerts_enabled_at is not distinct from old.alerts_enabled_at
     and new.deleted_at is not distinct from old.deleted_at
     and new.created_at is not distinct from old.created_at
     and (
       new.updated_at is not distinct from old.updated_at
       or new.updated_at > old.updated_at
     )
  then
    return new;
  end if;
  if public.is_co_owner(new.id) then
    raise exception 'Only the barn owner can change that';
  end if;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where policyname = 'task_assignments_co_owner_insert' and tablename = 'task_assignments'
  ) then
    create policy task_assignments_co_owner_insert on public.task_assignments
      for insert to authenticated
      with check (public.is_co_owner(barn_id));
  end if;
  if not exists (
    select 1 from pg_policies
    where policyname = 'task_assignments_co_owner_update' and tablename = 'task_assignments'
  ) then
    create policy task_assignments_co_owner_update on public.task_assignments
      for update to authenticated
      using (public.is_co_owner(barn_id))
      with check (public.is_co_owner(barn_id));
  end if;
  if not exists (
    select 1 from pg_policies
    where policyname = 'rides_co_owner_update' and tablename = 'rides'
  ) then
    create policy rides_co_owner_update on public.rides
      for update to authenticated
      using (public.is_co_owner(barn_id))
      with check (public.is_co_owner(barn_id));
  end if;
  if not exists (
    select 1 from pg_policies
    where policyname = 'barns_co_owner_update' and tablename = 'barns'
  ) then
    create policy barns_co_owner_update on public.barns
      for update to authenticated
      using (public.is_co_owner(id))
      with check (public.is_co_owner(id));
  end if;
  if to_regclass('public.barns') is not null
     and not exists (
       select 1 from pg_trigger
       where tgname = 'barns_co_owner_guard' and tgrelid = 'public.barns'::regclass
     ) then
    create trigger barns_co_owner_guard
      before update on public.barns
      for each row execute function public.guard_barn_co_owner();
  end if;
end $$;

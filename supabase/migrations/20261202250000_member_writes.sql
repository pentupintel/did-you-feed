-- Family members can add and edit chores, animals, and the calendar.
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again. It does not turn off row level security.
-- Hiding a row sets deleted_at. There is no delete policy and no delete grant
-- for signed-in people. The owner still manages the barn, invites, and who stays.
-- Sitters are not members. They do not gain these writes.

drop policy if exists animals_write on public.animals;
drop policy if exists animals_member_insert on public.animals;
drop policy if exists animals_member_update on public.animals;
create policy animals_member_insert on public.animals
  for insert to authenticated
  with check (public.is_member(barn_id));
create policy animals_member_update on public.animals
  for update to authenticated
  using (public.is_member(barn_id))
  with check (public.is_member(barn_id));

drop policy if exists tasks_owner on public.tasks;
drop policy if exists tasks_extra on public.tasks;
drop policy if exists tasks_member_insert on public.tasks;
drop policy if exists tasks_member_update on public.tasks;
create policy tasks_member_insert on public.tasks
  for insert to authenticated
  with check (public.is_member(barn_id));
create policy tasks_member_update on public.tasks
  for update to authenticated
  using (public.is_member(barn_id))
  with check (public.is_member(barn_id));

drop policy if exists events_write on public.events;
drop policy if exists events_member_insert on public.events;
drop policy if exists events_member_update on public.events;
create policy events_member_insert on public.events
  for insert to authenticated
  with check (public.is_member(barn_id));
create policy events_member_update on public.events
  for update to authenticated
  using (public.is_member(barn_id))
  with check (public.is_member(barn_id));

-- Completions already allow every member to check a chore off.
-- Quick notes sync as chip upserts, so members need the same insert and update.
drop policy if exists chips_write on public.chips;
drop policy if exists chips_member_insert on public.chips;
drop policy if exists chips_member_update on public.chips;
create policy chips_member_insert on public.chips
  for insert to authenticated
  with check (public.is_member(barn_id));
create policy chips_member_update on public.chips
  for update to authenticated
  using (public.is_member(barn_id))
  with check (public.is_member(barn_id));

revoke delete on table public.animals from authenticated;
revoke delete on table public.tasks from authenticated;
revoke delete on table public.events from authenticated;
revoke delete on table public.completions from authenticated;
revoke delete on table public.chips from authenticated;

-- Barn settings, membership, invites, and sitter links stay owner-only.
-- people_write, barns_update, and members_update are unchanged.

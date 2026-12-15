-- Pastures and Projects, behind a per-barn switch (barn_features).
-- Approved by Caroline Dec 13, 2026. Turned on for February Star Sanctuary only.
-- Safe to run again. Adds tables, one nullable column, and functions. No existing row is updated, deleted, or re-stamped.
-- RLS and triggers were tested inside a rolled-back transaction first (62 checks, 0 failed).
--
-- What it adds
--   barn_features   per-barn switches ('pastures', 'projects'). Members can read. Nobody in the app can write.
--   pastures        named places ("Front field"). Owner or co-owner writes. Soft delete.
--   animals.pasture_id   which pasture an animal is in. Nullable. Only a barn with 'pastures' on may set it.
--   projects        volunteer jobs. Owner or co-owner posts and removes. The author edits wording. Signed-up people or owners mark done.
--   project_signups one row per person per project. A person adds or drops only their own row.
--
-- Turning a barn on (run by Caroline's admin tools, with the service role or in the SQL editor):
--   insert into public.barn_features (barn_id, feature, enabled)
--   values ('<February Star Sanctuary barn id>', 'pastures', true), ('<same id>', 'projects', true)
--   on conflict (barn_id, feature) do update set enabled = excluded.enabled, updated_at = now();

-- 1. The switch table ------------------------------------------------------------------------------

create table if not exists public.barn_features (
  barn_id uuid not null references public.barns (id) on delete cascade,
  feature text not null,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (barn_id, feature),
  constraint barn_features_known check (feature in ('pastures', 'projects'))
);

alter table public.barn_features enable row level security;
alter table public.barn_features force row level security;

revoke all on table public.barn_features from public;
revoke all on table public.barn_features from anon;
revoke all on table public.barn_features from authenticated;
-- Read only for members. There is no insert, update, or delete grant and no write policy.
grant select on table public.barn_features to authenticated;

drop policy if exists barn_features_read on public.barn_features;
create policy barn_features_read on public.barn_features
  for select to authenticated
  using (public.is_member(barn_id));

create or replace function public.barn_has_feature(bid uuid, key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select enabled from public.barn_features where barn_id = bid and feature = key
  ), false);
$$;

revoke all on function public.barn_has_feature(uuid, text) from public;
revoke all on function public.barn_has_feature(uuid, text) from anon;
grant execute on function public.barn_has_feature(uuid, text) to authenticated;

-- Owner (member row or barns.owner_id) or co-owner.
create or replace function public.is_barn_manager(bid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_owner(bid)
      or public.is_co_owner(bid)
      or exists (select 1 from public.barns where id = bid and owner_id = auth.uid() and deleted_at is null);
$$;

revoke all on function public.is_barn_manager(uuid) from public;
revoke all on function public.is_barn_manager(uuid) from anon;
grant execute on function public.is_barn_manager(uuid) to authenticated;

-- 2. Pastures --------------------------------------------------------------------------------------

create table if not exists public.pastures (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  name text not null,
  sort integer not null default 0,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  device_id text,
  constraint pastures_name_length check (char_length(name) between 1 and 40)
);

alter table public.pastures enable row level security;
alter table public.pastures force row level security;

revoke all on table public.pastures from public;
revoke all on table public.pastures from anon;
revoke all on table public.pastures from authenticated;
grant select, insert, update on table public.pastures to authenticated;
revoke delete on table public.pastures from authenticated;

drop policy if exists pastures_read on public.pastures;
create policy pastures_read on public.pastures
  for select to authenticated
  using (public.is_member(barn_id) and public.barn_has_feature(barn_id, 'pastures'));

drop policy if exists pastures_write on public.pastures;
create policy pastures_write on public.pastures
  for insert to authenticated
  with check (
    public.is_barn_manager(barn_id)
    and public.barn_has_feature(barn_id, 'pastures')
  );

drop policy if exists pastures_update on public.pastures;
create policy pastures_update on public.pastures
  for update to authenticated
  using (
    public.is_barn_manager(barn_id)
    and public.barn_has_feature(barn_id, 'pastures')
  )
  with check (
    public.is_barn_manager(barn_id)
    and public.barn_has_feature(barn_id, 'pastures')
  );

drop trigger if exists pastures_reject_paused on public.pastures;
create trigger pastures_reject_paused
  before insert or update on public.pastures
  for each row execute function public.reject_paused_write();

drop trigger if exists keep_newer_updated_at on public.pastures;
create trigger keep_newer_updated_at
  before update on public.pastures
  for each row execute function public.ignore_older_update();

-- 3. Which pasture an animal is in -----------------------------------------------------------------

alter table public.animals add column if not exists pasture_id uuid;

-- A barn without the switch cannot set a pasture. Clearing one is always allowed.
create or replace function public.animal_pasture_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.pasture_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.pasture_id is not distinct from old.pasture_id then
    return new;
  end if;
  if not public.barn_has_feature(new.barn_id, 'pastures') then
    raise exception 'Pastures are not turned on for this barn';
  end if;
  if not exists (
    select 1 from public.pastures
    where id = new.pasture_id and barn_id = new.barn_id and deleted_at is null
  ) then
    raise exception 'That pasture is not in this barn';
  end if;
  return new;
end;
$$;

revoke all on function public.animal_pasture_guard() from public;
revoke all on function public.animal_pasture_guard() from anon;
revoke all on function public.animal_pasture_guard() from authenticated;

drop trigger if exists animals_pasture_guard on public.animals;
create trigger animals_pasture_guard
  before insert or update on public.animals
  for each row execute function public.animal_pasture_guard();
-- Who may edit an animal does not change: reject_member_care_write already limits helpers to photo_path.

-- 4. Projects --------------------------------------------------------------------------------------

create table if not exists public.projects (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  title text not null,
  details text not null default '',
  due_date date,
  needed integer not null default 1,
  author_id uuid,
  author_name text not null default '',
  done_at timestamptz,
  done_by_id uuid,
  done_by_name text,
  done_note text not null default '',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  device_id text,
  constraint projects_title_length check (char_length(title) between 1 and 120),
  constraint projects_details_length check (char_length(details) <= 2000),
  constraint projects_needed_range check (needed between 1 and 50),
  constraint projects_note_length check (char_length(done_note) <= 1000)
);

alter table public.projects enable row level security;
alter table public.projects force row level security;

revoke all on table public.projects from public;
revoke all on table public.projects from anon;
revoke all on table public.projects from authenticated;
grant select, insert, update on table public.projects to authenticated;
revoke delete on table public.projects from authenticated;

drop policy if exists projects_read on public.projects;
create policy projects_read on public.projects
  for select to authenticated
  using (public.is_member(barn_id) and public.barn_has_feature(barn_id, 'projects'));

drop policy if exists projects_insert on public.projects;
create policy projects_insert on public.projects
  for insert to authenticated
  with check (
    public.is_member(barn_id)
    and public.barn_has_feature(barn_id, 'projects')
    and author_id = auth.uid()
  );

drop policy if exists projects_update on public.projects;
create policy projects_update on public.projects
  for update to authenticated
  using (public.is_member(barn_id) and public.barn_has_feature(barn_id, 'projects'))
  with check (public.is_member(barn_id) and public.barn_has_feature(barn_id, 'projects'));

-- Who may do what on a project row:
--   post (insert)       owner or co-owner, as themselves
--   change the words    the author, while the project is not finished
--   mark done           someone signed up, or an owner or co-owner. Words stay as they were.
--   remove (deleted_at) owner or co-owner only. Nothing else changes.
create or replace function public.project_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  manager boolean;
  signed boolean;
begin
  if auth.uid() is null then
    return new;
  end if;
  manager := public.is_barn_manager(new.barn_id);
  if tg_op = 'INSERT' then
    if not manager then
      raise exception 'Only the owner or a co-owner can post a project';
    end if;
    if new.author_id is distinct from auth.uid() then
      raise exception 'You can only post a project as yourself';
    end if;
    if new.done_at is not null or new.deleted_at is not null then
      raise exception 'A new project starts open';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id
     or new.barn_id is distinct from old.barn_id
     or new.author_id is distinct from old.author_id
     or new.created_at is distinct from old.created_at
  then
    raise exception 'That part of a project stays as it was';
  end if;

  -- remove
  if new.deleted_at is distinct from old.deleted_at then
    if not manager then
      raise exception 'Only the owner or a co-owner can remove a project';
    end if;
    if new.title is distinct from old.title
       or new.details is distinct from old.details
       or new.due_date is distinct from old.due_date
       or new.needed is distinct from old.needed
       or new.done_at is distinct from old.done_at
       or new.done_by_id is distinct from old.done_by_id
       or new.done_by_name is distinct from old.done_by_name
       or new.done_note is distinct from old.done_note
    then
      raise exception 'Removing a project leaves the rest as it was';
    end if;
    return new;
  end if;

  -- mark done
  if new.done_at is distinct from old.done_at then
    if old.done_at is not null or new.done_at is null then
      raise exception 'A finished project stays finished';
    end if;
    if new.title is distinct from old.title
       or new.details is distinct from old.details
       or new.due_date is distinct from old.due_date
       or new.needed is distinct from old.needed
    then
      raise exception 'Marking done leaves the words as they were';
    end if;
    select exists (
      select 1 from public.project_signups
      where project_id = new.id and user_id = auth.uid() and deleted_at is null
    ) into signed;
    if not (manager or signed) then
      raise exception 'Only someone signed up, or an owner, can mark this done';
    end if;
    if new.done_by_id is distinct from auth.uid() then
      raise exception 'Mark it done as yourself';
    end if;
    return new;
  end if;

  -- change the words
  if old.done_at is not null then
    raise exception 'A finished project cannot be edited';
  end if;
  if old.author_id is not null and old.author_id = auth.uid() then
    return new;
  end if;
  raise exception 'Only the person who posted this can change its words';
end;
$$;

revoke all on function public.project_guard() from public;
revoke all on function public.project_guard() from anon;
revoke all on function public.project_guard() from authenticated;

drop trigger if exists projects_guard on public.projects;
create trigger projects_guard
  before insert or update on public.projects
  for each row execute function public.project_guard();

drop trigger if exists projects_reject_paused on public.projects;
create trigger projects_reject_paused
  before insert or update on public.projects
  for each row execute function public.reject_paused_write();

drop trigger if exists keep_newer_updated_at on public.projects;
create trigger keep_newer_updated_at
  before update on public.projects
  for each row execute function public.ignore_older_update();

-- 5. Sign-ups ----------------------------------------------------------------------------------------

create table if not exists public.project_signups (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null,
  person_name text not null default '',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  device_id text
);

-- One row per person per project. Dropping off sets deleted_at. Signing up again revives the same row.
create unique index if not exists project_signups_one_per_person
  on public.project_signups (project_id, user_id);

alter table public.project_signups enable row level security;
alter table public.project_signups force row level security;

revoke all on table public.project_signups from public;
revoke all on table public.project_signups from anon;
revoke all on table public.project_signups from authenticated;
grant select, insert, update on table public.project_signups to authenticated;
revoke delete on table public.project_signups from authenticated;

drop policy if exists project_signups_read on public.project_signups;
create policy project_signups_read on public.project_signups
  for select to authenticated
  using (public.is_member(barn_id) and public.barn_has_feature(barn_id, 'projects'));

drop policy if exists project_signups_insert on public.project_signups;
create policy project_signups_insert on public.project_signups
  for insert to authenticated
  with check (
    public.is_member(barn_id)
    and public.barn_has_feature(barn_id, 'projects')
    and user_id = auth.uid()
  );

drop policy if exists project_signups_update on public.project_signups;
create policy project_signups_update on public.project_signups
  for update to authenticated
  using (user_id = auth.uid() and public.is_member(barn_id) and public.barn_has_feature(barn_id, 'projects'))
  with check (user_id = auth.uid() and public.is_member(barn_id) and public.barn_has_feature(barn_id, 'projects'));

-- A person adds or drops only their own row. The project must be open. A full project takes no more people.
create or replace function public.project_signup_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.projects%rowtype;
  taken integer;
  becoming_live boolean;
begin
  if auth.uid() is null then
    return new;
  end if;
  select * into p from public.projects where id = new.project_id and barn_id = new.barn_id;
  if p.id is null then
    raise exception 'That project is not in this barn';
  end if;
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.barn_id is distinct from old.barn_id
       or new.project_id is distinct from old.project_id
       or new.user_id is distinct from old.user_id
       or new.created_at is distinct from old.created_at
    then
      raise exception 'That part of a sign-up stays as it was';
    end if;
  end if;
  becoming_live := new.deleted_at is null and (tg_op = 'INSERT' or old.deleted_at is not null);
  if becoming_live then
    if p.deleted_at is not null or p.done_at is not null then
      raise exception 'This project is closed';
    end if;
    select count(*) into taken from public.project_signups
    where project_id = new.project_id and deleted_at is null and id <> new.id;
    if taken >= p.needed then
      raise exception 'This project has all the people it needs';
    end if;
  elsif new.deleted_at is not null and (tg_op = 'INSERT' or old.deleted_at is null) then
    if p.done_at is not null then
      raise exception 'This project is finished';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.project_signup_guard() from public;
revoke all on function public.project_signup_guard() from anon;
revoke all on function public.project_signup_guard() from authenticated;

drop trigger if exists project_signups_guard on public.project_signups;
create trigger project_signups_guard
  before insert or update on public.project_signups
  for each row execute function public.project_signup_guard();

drop trigger if exists project_signups_reject_paused on public.project_signups;
create trigger project_signups_reject_paused
  before insert or update on public.project_signups
  for each row execute function public.reject_paused_write();

drop trigger if exists keep_newer_updated_at on public.project_signups;
create trigger keep_newer_updated_at
  before update on public.project_signups
  for each row execute function public.ignore_older_update();

-- Left for the release step, not this draft:
--   * sitter links (token-only sitters) do not see Projects. Signed-in sitters and helpers do.
--   * Realtime publication and a delete-barn cleanup follow the same pattern as journal_notes.

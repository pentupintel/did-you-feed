-- Did You Feed? Round 2
-- Paste this whole file into the Supabase SQL editor and run it once.
-- One subscription will belong to the barn (Round 3). Family members and sitter
-- links are unlimited. Removing someone sets removed_at / revoked_at, and every
-- policy checks that, so access stops on the next request.

create extension if not exists pgcrypto with schema extensions;

create or replace function public.token_hash(p_token text)
returns text
language sql
immutable
as $$
  select encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');
$$;

-- The account. Billing in Round 3 attaches to this row, never to a person.
create table if not exists public.barns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users (id) on delete cascade,
  plan text not null default 'free',
  subscription_status text not null default 'none',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  barn_id uuid not null references public.barns (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  role text not null check (role in ('owner', 'helper')),
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (barn_id, user_id)
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  barn_id uuid not null references public.barns (id) on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null,
  accepted_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.sitter_links (
  id uuid primary key default gen_random_uuid(),
  barn_id uuid not null references public.barns (id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now()
);

-- Every animal in the barn. Horses are type 'horse' and stay the default.
-- Tasks still store chosen ids in horse_ids; that list may include any type.
create table if not exists public.animals (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  name text not null,
  type text not null default 'horse',
  type_label text not null default '',
  color text not null default 'chestnut',
  notes text not null default '',
  feed text not null default '',
  supplements text not null default '',
  sitter_notes text not null default '',
  archived boolean not null default false,
  photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  device_id text
);

-- One place for the barn size. Must match ANIMAL_CAP in src/domain/types.ts.
create or replace function public.animal_cap()
returns integer
language sql
immutable
as $$ select 20 $$;

create or replace function public.enforce_animal_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  live integer;
begin
  if new.deleted_at is not null or coalesce(new.archived, false) then
    return new;
  end if;
  select count(*) into live
  from public.animals
  where barn_id = new.barn_id
    and deleted_at is null
    and archived = false
    and id is distinct from new.id;
  if live >= public.animal_cap() then
    raise exception 'This barn holds % animals. Hide one to add another.', public.animal_cap();
  end if;
  return new;
end;
$$;

drop trigger if exists animals_cap on public.animals;
create trigger animals_cap
  before insert or update on public.animals
  for each row
  execute function public.enforce_animal_cap();

create table if not exists public.people (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  name text not null,
  role text not null default 'helper',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  device_id text
);

create table if not exists public.tasks (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  title text not null,
  kind text not null,
  horse_ids uuid[] not null default '{}',
  time text,
  start_date date not null,
  repeat jsonb not null default '{"type":"once"}',
  pin_to_today_on date,
  show_on_calendar boolean not null default false,
  alerts boolean not null default true,
  med_days int,
  dose text,
  notes text not null default '',
  end_date date,
  span_days int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  device_id text
);

create table if not exists public.events (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  title text not null,
  type text not null,
  date date not null,
  time text,
  horse_ids uuid[] not null default '{}',
  notes text not null default '',
  attended boolean not null default false,
  pin_to_today_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  device_id text
);

create table if not exists public.completions (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  task_id uuid,
  date date not null,
  horse_ids uuid[] not null default '{}',
  title_snapshot text not null,
  kind_snapshot text not null,
  horse_names text[] not null default '{}',
  water_filled boolean not null default false,
  stalls_cleaned boolean not null default false,
  chips text[] not null default '{}',
  note text not null default '',
  dose_logged boolean not null default false,
  dose_snapshot text,
  med_day int,
  med_total int,
  person_name text,
  chip_horses jsonb not null default '[]',
  photo_path text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  device_id text
);

create table if not exists public.chips (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  label text not null,
  sort int not null default 0,
  scope text not null default 'barn',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  device_id text
);

create table if not exists public.notices (
  id text primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  kind text not null check (kind in ('done', 'all_done', 'who_fed')),
  body text not null,
  task_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.alert_marks (
  id text primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  sent int not null default 0,
  last_at timestamptz not null default now()
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  barn_id uuid not null references public.barns (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.photo_tickets (
  id uuid primary key default gen_random_uuid(),
  barn_id uuid not null references public.barns (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz
);

create index if not exists animals_barn on public.animals (barn_id);
create index if not exists tasks_barn on public.tasks (barn_id);
create index if not exists completions_barn on public.completions (barn_id, date);
create index if not exists members_user on public.members (user_id);

-- Membership checks ignore removed people. Security definer avoids RLS loops.
create or replace function public.is_member(bid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.barn_id = bid
      and m.user_id = auth.uid()
      and m.removed_at is null
  );
$$;

create or replace function public.is_owner(bid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.barn_id = bid
      and m.user_id = auth.uid()
      and m.role = 'owner'
      and m.removed_at is null
  );
$$;

alter table public.barns enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.sitter_links enable row level security;
alter table public.animals enable row level security;
alter table public.people enable row level security;
alter table public.tasks enable row level security;
alter table public.events enable row level security;
alter table public.completions enable row level security;
alter table public.chips enable row level security;
alter table public.notices enable row level security;
alter table public.alert_marks enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.photo_tickets enable row level security;

drop policy if exists barns_select on public.barns;
create policy barns_select on public.barns for select to authenticated
  using (public.is_member(id));
drop policy if exists barns_insert on public.barns;
create policy barns_insert on public.barns for insert to authenticated
  with check (owner_id = auth.uid());
drop policy if exists barns_update on public.barns;
create policy barns_update on public.barns for update to authenticated
  using (public.is_owner(id)) with check (public.is_owner(id));

drop policy if exists members_select on public.members;
create policy members_select on public.members for select to authenticated
  using (public.is_member(barn_id) or user_id = auth.uid());
drop policy if exists members_insert_owner on public.members;
create policy members_insert_owner on public.members for insert to authenticated
  with check (
    user_id = auth.uid()
    and role = 'owner'
    and removed_at is null
    and exists (select 1 from public.barns b where b.id = barn_id and b.owner_id = auth.uid())
  );
drop policy if exists members_update on public.members;
create policy members_update on public.members for update to authenticated
  using (public.is_owner(barn_id)) with check (public.is_owner(barn_id));

-- Helpers may read everything in the barn. Only the owner changes routines.
drop policy if exists animals_all on public.animals;
create policy animals_read on public.animals for select to authenticated using (public.is_member(barn_id));
create policy animals_write on public.animals for all to authenticated
  using (public.is_owner(barn_id)) with check (public.is_owner(barn_id));

drop policy if exists people_read on public.people;
create policy people_read on public.people for select to authenticated using (public.is_member(barn_id));
create policy people_write on public.people for all to authenticated
  using (public.is_owner(barn_id)) with check (public.is_owner(barn_id));

drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks for select to authenticated using (public.is_member(barn_id));
create policy tasks_owner on public.tasks for all to authenticated
  using (public.is_owner(barn_id)) with check (public.is_owner(barn_id));
create policy tasks_extra on public.tasks for insert to authenticated
  with check (kind = 'extra' and public.is_member(barn_id));

drop policy if exists events_read on public.events;
create policy events_read on public.events for select to authenticated using (public.is_member(barn_id));
create policy events_write on public.events for all to authenticated
  using (public.is_owner(barn_id)) with check (public.is_owner(barn_id));

drop policy if exists completions_read on public.completions;
create policy completions_read on public.completions for select to authenticated using (public.is_member(barn_id));
create policy completions_insert on public.completions for insert to authenticated
  with check (public.is_member(barn_id));
create policy completions_update on public.completions for update to authenticated
  using (public.is_member(barn_id)) with check (public.is_member(barn_id));

drop policy if exists chips_read on public.chips;
create policy chips_read on public.chips for select to authenticated using (public.is_member(barn_id));
create policy chips_write on public.chips for all to authenticated
  using (public.is_owner(barn_id)) with check (public.is_owner(barn_id));

drop policy if exists notices_read on public.notices;
create policy notices_read on public.notices for select to authenticated using (public.is_member(barn_id));
create policy notices_insert on public.notices for insert to authenticated
  with check (public.is_member(barn_id) and kind in ('done', 'all_done'));

drop policy if exists alerts_read on public.alert_marks;
create policy alerts_read on public.alert_marks for select to authenticated using (public.is_member(barn_id));
create policy alerts_write on public.alert_marks for all to authenticated
  using (public.is_member(barn_id)) with check (public.is_member(barn_id));

drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(barn_id));

drop policy if exists invites_owner on public.invites;
create policy invites_owner on public.invites for select to authenticated using (public.is_owner(barn_id));

drop policy if exists sitters_owner on public.sitter_links;
create policy sitters_owner on public.sitter_links for select to authenticated using (public.is_owner(barn_id));

-- Owner actions. No limit on how many people or links a barn may have.
create or replace function public.create_invite(p_barn uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  code text;
begin
  if not public.is_owner(p_barn) then
    raise exception 'Only the owner can invite someone';
  end if;
  code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  insert into public.invites (barn_id, code_hash, expires_at)
  values (p_barn, public.token_hash(code), now() + interval '7 days');
  return code;
end;
$$;

create or replace function public.accept_invite(p_code text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invites%rowtype;
  member_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  select * into inv from public.invites
  where code_hash = public.token_hash(p_code)
    and expires_at > now()
    and accepted_by is null;
  if inv.id is null then
    raise exception 'That invite is not active';
  end if;
  insert into public.members (barn_id, user_id, name, role)
  values (inv.barn_id, auth.uid(), coalesce(nullif(trim(p_name), ''), 'Helper'), 'helper')
  on conflict (barn_id, user_id) do update
    set removed_at = null, name = excluded.name, role = 'helper'
  returning id into member_id;
  update public.invites set accepted_by = auth.uid() where id = inv.id;
  return inv.barn_id;
end;
$$;

create or replace function public.remove_member(p_member uuid)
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
    raise exception 'Not found';
  end if;
  if not public.is_owner(row.barn_id) then
    raise exception 'Only the owner can remove someone';
  end if;
  if row.role = 'owner' then
    raise exception 'The owner stays on the barn';
  end if;
  update public.members set removed_at = now() where id = p_member;
end;
$$;

create or replace function public.create_sitter_link(p_barn uuid, p_name text, p_days int, p_end timestamptz)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  tok text;
  exp timestamptz;
begin
  if not public.is_owner(p_barn) then
    raise exception 'Only the owner can make a sitter link';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'The sitter needs a name';
  end if;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  exp := coalesce(p_end, now() + make_interval(days => greatest(coalesce(p_days, 3), 1)));
  insert into public.sitter_links (barn_id, name, token_hash, expires_at, created_by)
  values (p_barn, trim(p_name), public.token_hash(tok), exp, auth.uid());
  return tok;
end;
$$;

create or replace function public.revoke_sitter_link(p_link uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  b uuid;
begin
  select barn_id into b from public.sitter_links where id = p_link;
  if b is null then
    raise exception 'Not found';
  end if;
  if not public.is_owner(b) then
    raise exception 'Only the owner can turn a link off';
  end if;
  update public.sitter_links set revoked_at = now() where id = p_link;
end;
$$;

create or replace function public.sitter_open(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  link public.sitter_links%rowtype;
  barn_name text;
begin
  select * into link from public.sitter_links
  where token_hash = public.token_hash(p_token)
    and revoked_at is null
    and expires_at > now();
  if link.id is null then
    raise exception 'This sitter link is not active';
  end if;
  select name into barn_name from public.barns where id = link.barn_id;
  return jsonb_build_object(
    'barnId', link.barn_id,
    'barnName', barn_name,
    'sitterName', link.name,
    'expiresAt', link.expires_at,
    'animals', coalesce((select jsonb_agg(to_jsonb(a)) from public.animals a where a.barn_id = link.barn_id and a.deleted_at is null), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(to_jsonb(t)) from public.tasks t where t.barn_id = link.barn_id and t.deleted_at is null), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e)) from public.events e where e.barn_id = link.barn_id and e.deleted_at is null), '[]'::jsonb),
    'completions', coalesce((select jsonb_agg(to_jsonb(c)) from public.completions c where c.barn_id = link.barn_id and c.deleted_at is null), '[]'::jsonb),
    'chips', coalesce((select jsonb_agg(to_jsonb(ch)) from public.chips ch where ch.barn_id = link.barn_id and ch.deleted_at is null), '[]'::jsonb)
  );
end;
$$;

create or replace function public.sitter_complete(p_token text, p_body jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  link public.sitter_links%rowtype;
  new_id uuid := gen_random_uuid();
begin
  select * into link from public.sitter_links
  where token_hash = public.token_hash(p_token)
    and revoked_at is null
    and expires_at > now();
  if link.id is null then
    raise exception 'This sitter link is not active';
  end if;
  insert into public.completions (
    id, barn_id, task_id, date, horse_ids, title_snapshot, kind_snapshot, horse_names,
    water_filled, stalls_cleaned, chips, note, dose_logged, dose_snapshot, med_day, med_total,
    person_name, chip_horses, photo_path, created_at, updated_at
  ) values (
    new_id,
    link.barn_id,
    nullif(p_body->>'taskId', '')::uuid,
    (p_body->>'date')::date,
    coalesce(array(select jsonb_array_elements_text(p_body->'horseIds'))::uuid[], '{}'),
    coalesce(p_body->>'title', 'Task'),
    coalesce(p_body->>'kind', 'other'),
    coalesce(array(select jsonb_array_elements_text(p_body->'horseNames')), '{}'),
    coalesce((p_body->>'waterFilled')::boolean, false),
    coalesce((p_body->>'stallsCleaned')::boolean, false),
    coalesce(array(select jsonb_array_elements_text(p_body->'chips')), '{}'),
    coalesce(p_body->>'note', ''),
    coalesce((p_body->>'doseLogged')::boolean, false),
    p_body->>'dose',
    nullif(p_body->>'medDay', '')::int,
    nullif(p_body->>'medTotal', '')::int,
    link.name,
    coalesce(p_body->'chipHorses', '[]'::jsonb),
    p_body->>'photoPath',
    now(),
    now()
  );
  insert into public.notices (id, barn_id, kind, body, task_id)
  values (
    gen_random_uuid()::text,
    link.barn_id,
    'done',
    'Done by ' || link.name || ' at ' || to_char(now(), 'HH:MI AM'),
    nullif(p_body->>'taskId', '')::uuid
  );
  return new_id;
end;
$$;

create or replace function public.sitter_photo_ticket(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  link public.sitter_links%rowtype;
  ticket uuid := gen_random_uuid();
begin
  select * into link from public.sitter_links
  where token_hash = public.token_hash(p_token)
    and revoked_at is null
    and expires_at > now();
  if link.id is null then
    raise exception 'This sitter link is not active';
  end if;
  insert into public.photo_tickets (id, barn_id, expires_at)
  values (ticket, link.barn_id, now() + interval '20 minutes');
  return ticket;
end;
$$;

revoke all on function public.create_invite(uuid) from public;
revoke all on function public.accept_invite(text, text) from public;
revoke all on function public.remove_member(uuid) from public;
revoke all on function public.create_sitter_link(uuid, text, int, timestamptz) from public;
revoke all on function public.revoke_sitter_link(uuid) from public;
revoke all on function public.sitter_open(text) from public;
revoke all on function public.sitter_complete(text, jsonb) from public;
revoke all on function public.sitter_photo_ticket(text) from public;

grant execute on function public.create_invite(uuid) to authenticated;
grant execute on function public.accept_invite(text, text) to authenticated;
grant execute on function public.remove_member(uuid) to authenticated;
grant execute on function public.create_sitter_link(uuid, text, int, timestamptz) to authenticated;
grant execute on function public.revoke_sitter_link(uuid) to authenticated;
grant execute on function public.sitter_open(text) to anon, authenticated;
grant execute on function public.sitter_complete(text, jsonb) to anon, authenticated;
grant execute on function public.sitter_photo_ticket(text) to anon, authenticated;

insert into storage.buckets (id, name, public)
values ('notes', 'notes', false)
on conflict (id) do nothing;

drop policy if exists notes_member_read on storage.objects;
create policy notes_member_read on storage.objects for select to authenticated
  using (
    bucket_id = 'notes'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists notes_member_write on storage.objects;
create policy notes_member_write on storage.objects for insert to authenticated
  with check (
    bucket_id = 'notes'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists notes_ticket_write on storage.objects;
create policy notes_ticket_write on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'notes'
    and exists (
      select 1 from public.photo_tickets t
      where t.id::text = (storage.foldername(name))[1]
        and t.used_at is null
        and t.expires_at > now()
    )
  );

-- Realtime so a second phone updates without a refresh.
do $$
declare
  t text;
begin
  foreach t in array array['animals','people','tasks','events','completions','chips','notices','members','sitter_links']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then
      null;
    when others then
      null;
    end;
  end loop;
end $$;

-- Per-feeding feed for an animal. Paste once into the SQL editor. Not run from the app.
-- feed_by_time stays false until someone turns on "Different feed at different times".
-- Empty fields are stored as blank text. The phone marks deleted_at. It cannot delete the row.

alter table public.animals add column if not exists feed_by_time boolean not null default false;

create table if not exists public.animal_feedings (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  horse_id uuid not null references public.animals (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  grain text not null default '',
  hay text not null default '',
  supplements text not null default '',
  medications text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  device_id text
);

alter table public.animal_feedings enable row level security;
alter table public.animal_feedings force row level security;

revoke all on table public.animal_feedings from public;
revoke all on table public.animal_feedings from anon;
revoke all on table public.animal_feedings from authenticated;
grant select, insert, update on table public.animal_feedings to authenticated;
revoke delete on table public.animal_feedings from authenticated;

drop policy if exists animal_feedings_read on public.animal_feedings;
create policy animal_feedings_read on public.animal_feedings
  for select to authenticated
  using (public.is_member(barn_id));

drop policy if exists animal_feedings_insert on public.animal_feedings;
create policy animal_feedings_insert on public.animal_feedings
  for insert to authenticated
  with check (
    public.is_member(barn_id)
    and not public.barn_is_paused(barn_id)
  );

drop policy if exists animal_feedings_update on public.animal_feedings;
create policy animal_feedings_update on public.animal_feedings
  for update to authenticated
  using (public.is_member(barn_id) and not public.barn_is_paused(barn_id))
  with check (public.is_member(barn_id) and not public.barn_is_paused(barn_id));

drop trigger if exists animal_feedings_reject_paused on public.animal_feedings;
create trigger animal_feedings_reject_paused
  before insert or update on public.animal_feedings
  for each row execute function public.reject_paused_write();

create index if not exists animal_feedings_horse_task
  on public.animal_feedings (horse_id, task_id)
  where deleted_at is null;

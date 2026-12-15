-- Extra photos for an animal. Position 0 is the profile picture and stays
-- copied onto animals.photo_path by the app. Paste once. Safe to run again.
-- Files stay in the private animal-photos bucket. No storage policy changes.

create table if not exists public.animal_photos (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  animal_id uuid not null references public.animals (id) on delete cascade,
  path text,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists animal_photos_animal
  on public.animal_photos (animal_id, position)
  where deleted_at is null;

alter table public.animal_photos enable row level security;
alter table public.animal_photos force row level security;

revoke all on table public.animal_photos from public;
revoke all on table public.animal_photos from anon;
grant select, insert, update on table public.animal_photos to authenticated;
revoke delete on table public.animal_photos from authenticated;

drop policy if exists animal_photos_read on public.animal_photos;
create policy animal_photos_read on public.animal_photos
  for select to authenticated
  using (public.is_member(barn_id));

drop policy if exists animal_photos_insert on public.animal_photos;
create policy animal_photos_insert on public.animal_photos
  for insert to authenticated
  with check (public.is_member(barn_id) and not public.barn_is_paused(barn_id));

drop policy if exists animal_photos_update on public.animal_photos;
create policy animal_photos_update on public.animal_photos
  for update to authenticated
  using (public.is_member(barn_id) and not public.barn_is_paused(barn_id))
  with check (public.is_member(barn_id) and not public.barn_is_paused(barn_id));

drop trigger if exists animal_photos_reject_paused on public.animal_photos;
create trigger animal_photos_reject_paused
  before insert or update on public.animal_photos
  for each row execute function public.reject_paused_write();

-- The animal's current profile picture becomes photo #1.
insert into public.animal_photos (id, barn_id, animal_id, path, position, created_at, updated_at)
select gen_random_uuid(), a.barn_id, a.id, a.photo_path, 0, now(), now()
from public.animals a
where a.photo_path is not null
  and a.deleted_at is null
  and not exists (
    select 1 from public.animal_photos p
    where p.animal_id = a.id
  );

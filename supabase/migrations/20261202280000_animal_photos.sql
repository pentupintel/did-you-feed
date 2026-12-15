-- Share animal photos inside the barn. Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again. It does not turn off row level security.
-- The bucket is private. Signed-in barn members can read and replace a photo.
-- They cannot delete one. No service role is used.

insert into storage.buckets (id, name, public)
values ('animal-photos', 'animal-photos', false)
on conflict (id) do update set public = false;

alter table public.animals add column if not exists photo_path text;

alter table storage.objects enable row level security;

drop policy if exists animal_photos_select on storage.objects;
create policy animal_photos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'animal-photos'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists animal_photos_insert on storage.objects;
create policy animal_photos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'animal-photos'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists animal_photos_update on storage.objects;
create policy animal_photos_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'animal-photos'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  )
  with check (
    bucket_id = 'animal-photos'
    and public.is_member(((storage.foldername(name))[1])::uuid)
  );

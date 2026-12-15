-- Did You Feed? animal photos: private storage bucket + photo column + barn-scoped access.
-- Safe to run again. Storage already has row security turned on.
insert into storage.buckets (id, name, public)
values ('animal-photos', 'animal-photos', false)
on conflict (id) do update set public = false;

alter table public.animals add column if not exists photo_path text;

drop policy if exists animal_photos_select on storage.objects;
create policy animal_photos_select on storage.objects
  for select to authenticated
  using (bucket_id = 'animal-photos'
    and (
      public.is_member(((storage.foldername(name))[1])::uuid)
      or exists (
        select 1 from public.barns b
        where b.id = ((storage.foldername(name))[1])::uuid
          and b.owner_id = auth.uid()
      )
    ));

drop policy if exists animal_photos_insert on storage.objects;
create policy animal_photos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'animal-photos'
    and (
      public.is_member(((storage.foldername(name))[1])::uuid)
      or exists (
        select 1 from public.barns b
        where b.id = ((storage.foldername(name))[1])::uuid
          and b.owner_id = auth.uid()
      )
    ));

drop policy if exists animal_photos_update on storage.objects;
create policy animal_photos_update on storage.objects
  for update to authenticated
  using (bucket_id = 'animal-photos'
    and (
      public.is_member(((storage.foldername(name))[1])::uuid)
      or exists (
        select 1 from public.barns b
        where b.id = ((storage.foldername(name))[1])::uuid
          and b.owner_id = auth.uid()
      )
    ))
  with check (bucket_id = 'animal-photos'
    and (
      public.is_member(((storage.foldername(name))[1])::uuid)
      or exists (
        select 1 from public.barns b
        where b.id = ((storage.foldername(name))[1])::uuid
          and b.owner_id = auth.uid()
      )
    ));

-- Read-only check: expect bucket_private true, photo_path_column 1, policies insert,select,update
select
  (select not public from storage.buckets where id = 'animal-photos') as bucket_private,
  (select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'animals' and column_name = 'photo_path') as photo_path_column,
  (select string_agg(cmd::text, ',' order by cmd) from pg_policies
     where schemaname = 'storage' and tablename = 'objects' and policyname like 'animal_photos_%') as policies;

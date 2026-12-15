-- Did You Feed? Let a JPEG under the barn folder upload.
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again. The bucket stays private.
-- A folder that is not a barn id no longer aborts the request with a uuid error.
-- The grant is skipped when this role cannot change storage.objects.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('animal-photos', 'animal-photos', false, 5242880, null)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = null;

alter table public.animals add column if not exists photo_path text;

do $$
begin
  begin
    grant select, insert, update on storage.objects to authenticated;
  exception
    when insufficient_privilege then
      raise notice 'storage.objects grant skipped';
  end;
end $$;

create or replace function public.animal_photo_allowed(folder text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    folder ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (
      public.is_member(folder::uuid)
      or exists (
        select 1 from public.barns b
        where b.id = folder::uuid
          and b.owner_id = auth.uid()
      )
    );
$$;

revoke all on function public.animal_photo_allowed(text) from public;
revoke all on function public.animal_photo_allowed(text) from anon;
grant execute on function public.animal_photo_allowed(text) to authenticated;

drop policy if exists animal_photos_select on storage.objects;
create policy animal_photos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'animal-photos'
    and public.animal_photo_allowed((storage.foldername(name))[1])
  );

drop policy if exists animal_photos_insert on storage.objects;
create policy animal_photos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'animal-photos'
    and public.animal_photo_allowed((storage.foldername(name))[1])
  );

drop policy if exists animal_photos_update on storage.objects;
create policy animal_photos_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'animal-photos'
    and public.animal_photo_allowed((storage.foldername(name))[1])
  )
  with check (
    bucket_id = 'animal-photos'
    and public.animal_photo_allowed((storage.foldername(name))[1])
  );

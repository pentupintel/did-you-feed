-- Did You Feed? build 122: photos on notes (journal_notes).
-- Paste this whole file into the Supabase SQL editor and run it once. Safe to run again.
-- Up to 3 photos per note (same as feed photos). Files live in a new private bucket,
-- journal-photos, at barnId/noteId/photoId.jpg, with the same member checks as feed photos.
-- Do not enable row level security on storage.objects here. It is already on.
-- Notes are never hard-deleted. Photo files are never deleted by the app.

-- 1) The photo list on each note.
alter table public.journal_notes
  add column if not exists photos text[] not null default '{}';

alter table public.journal_notes drop constraint if exists journal_notes_photos_cap;
alter table public.journal_notes
  add constraint journal_notes_photos_cap check (coalesce(cardinality(photos), 0) <= 3);

-- 2) Private bucket. JPEG only, 5 MB cap (the phone shrinks photos to about 1 MB first).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('journal-photos', 'journal-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg'];

-- 3) Storage policies. The first folder is the barn id.
--    Read: any current member of that barn (owner, co-owner, helper, sitter login inside its dates).
--    Add: the same people, while the barn is not paused.
--    No update and no delete policy: the app uploads with upsert off and a fresh photo id,
--    so nobody can overwrite or remove someone else's picture.
--    feed_photo_member / feed_photo_write_allowed already exist (feed lines migration) and
--    only check "member of the barn in the first folder", so they are reused as-is.
drop policy if exists journal_photos_select on storage.objects;
create policy journal_photos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'journal-photos'
    and public.feed_photo_member((storage.foldername(name))[1])
  );

drop policy if exists journal_photos_insert on storage.objects;
create policy journal_photos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'journal-photos'
    and public.feed_photo_write_allowed((storage.foldername(name))[1])
  );

-- 4) Note guard, same rules as before plus photos:
--    * the author changes wording and photos on their own note;
--    * an owner, co-owner or barn owner may soft-delete, but not change wording or photos;
--    * every photo path must sit in this barn's folder for this note.
create or replace function public.journal_note_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  co_owner boolean := false;
  has_co boolean := false;
  bad_path boolean := false;
begin
  if auth.uid() is null then
    return new;
  end if;
  select exists (
    select 1 from unnest(coalesce(new.photos, '{}'::text[])) as p(path)
    where p.path is null
       or position('..' in p.path) > 0
       or left(p.path, length(new.barn_id::text || '/' || new.id::text || '/'))
          <> new.barn_id::text || '/' || new.id::text || '/'
  ) into bad_path;
  if bad_path then
    raise exception 'That photo does not belong to this note';
  end if;
  if tg_op = 'INSERT' then
    if new.author_id is distinct from auth.uid() then
      raise exception 'You can only add a note as yourself';
    end if;
    return new;
  end if;
  if new.id is distinct from old.id
     or new.barn_id is distinct from old.barn_id
     or new.horse_id is distinct from old.horse_id
     or new.note_date is distinct from old.note_date
     or new.author_id is distinct from old.author_id
     or new.created_at is distinct from old.created_at
  then
    raise exception 'That part of a note stays as it was';
  end if;
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'members' and column_name = 'co_owner'
  ) into has_co;
  if has_co then
    execute $q$
      select exists (
        select 1 from public.members
        where barn_id = $1
          and user_id = auth.uid()
          and removed_at is null
          and co_owner is true
      )
    $q$ into co_owner using new.barn_id;
  end if;
  if new.deleted_at is distinct from old.deleted_at then
    if public.is_owner(new.barn_id)
       or co_owner
       or exists (select 1 from public.barns where id = new.barn_id and owner_id = auth.uid())
    then
      if new.body is not distinct from old.body
         and new.author_name is not distinct from old.author_name
         and new.device_id is not distinct from old.device_id
         and new.photos is not distinct from old.photos
      then
        return new;
      end if;
      raise exception 'You can remove this note, not rewrite it';
    end if;
    raise exception 'Only the owner can remove a note';
  end if;
  if old.author_id is not null and old.author_id = auth.uid() then
    return new;
  end if;
  raise exception 'You can only change your own note';
end;
$$;

revoke all on function public.journal_note_guard() from public;
revoke all on function public.journal_note_guard() from anon;
revoke all on function public.journal_note_guard() from authenticated;

-- The existing journal_notes_guard trigger already calls this function. No trigger change.

-- Check: should show the bucket private, 2 policies, and the photos column.
select
  b.id,
  b.public,
  b.file_size_limit,
  b.allowed_mime_types,
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'journal_notes' and column_name = 'photos'
  ) as photos_column,
  (
    select count(*) from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname like 'journal_photos_%'
  ) as journal_photo_policies
from storage.buckets b
where b.id = 'journal-photos';

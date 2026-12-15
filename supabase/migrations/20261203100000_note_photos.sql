-- Did You Feed? Share a photo on a note inside the barn.
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again. The notes bucket stays private.
-- Policies call security-definer helpers. They do not read photo_tickets or barns directly.
-- Do not enable row level security on storage.objects here. It is already on.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notes', 'notes', false, 5242880, null)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = null;

alter table public.completions add column if not exists photo_path text;

do $$
begin
  begin
    grant select, insert, update on storage.objects to authenticated;
    grant select, insert on storage.objects to anon;
  exception
    when insufficient_privilege then
      raise notice 'storage.objects grant skipped';
  end;
end $$;

create or replace function public.note_photo_allowed(folder text)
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

create or replace function public.photo_ticket_valid(folder text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.photo_tickets t
    where t.id::text = folder
      and t.used_at is null
      and t.expires_at > now()
  );
$$;

revoke all on function public.note_photo_allowed(text) from public;
revoke all on function public.note_photo_allowed(text) from anon;
grant execute on function public.note_photo_allowed(text) to authenticated;

revoke all on function public.photo_ticket_valid(text) from public;
grant execute on function public.photo_ticket_valid(text) to anon, authenticated;

drop policy if exists notes_member_read on storage.objects;
drop policy if exists notes_member_write on storage.objects;
drop policy if exists notes_select on storage.objects;
drop policy if exists notes_insert on storage.objects;
drop policy if exists notes_update on storage.objects;

create policy notes_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'notes'
    and public.note_photo_allowed((storage.foldername(name))[1])
  );

create policy notes_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'notes'
    and public.note_photo_allowed((storage.foldername(name))[1])
  );

create policy notes_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'notes'
    and public.note_photo_allowed((storage.foldername(name))[1])
  )
  with check (
    bucket_id = 'notes'
    and public.note_photo_allowed((storage.foldername(name))[1])
  );

drop policy if exists notes_ticket_write on storage.objects;
create policy notes_ticket_write on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'notes'
    and public.photo_ticket_valid((storage.foldername(name))[1])
  );

-- True only for an active sitter link, and only for a photo in that barn.
-- The first folder is the barn id, or a photo ticket issued for that barn.
-- Signing the URL is not done here. The sitter edge function signs it.
drop function if exists public.sitter_note_photo_url(text, text);

create or replace function public.sitter_may_view_note_photo(p_token text, p_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  link public.sitter_links%rowtype;
  folder text;
begin
  if p_token is null or length(btrim(p_token)) = 0 then
    return false;
  end if;
  if p_path is null or length(btrim(p_path)) = 0 or position('..' in p_path) > 0 or left(p_path, 1) = '/' then
    return false;
  end if;
  select * into link from public.sitter_links
  where token_hash = public.token_hash(btrim(p_token))
    and revoked_at is null
    and expires_at > now();
  if link.id is null then
    return false;
  end if;
  folder := split_part(p_path, '/', 1);
  if folder = link.barn_id::text then
    return true;
  end if;
  return exists (
    select 1 from public.photo_tickets t
    where t.id::text = folder
      and t.barn_id = link.barn_id
  );
end;
$$;

create or replace function public.sitter_note_photo_paths(p_token text)
returns setof text
language sql
stable
security definer
set search_path = public
as $$
  select c.photo_path
  from public.sitter_links link
  join public.completions c on c.barn_id = link.barn_id
  where link.token_hash = public.token_hash(btrim(p_token))
    and link.revoked_at is null
    and link.expires_at > now()
    and c.deleted_at is null
    and c.photo_path is not null
    and public.sitter_may_view_note_photo(p_token, c.photo_path);
$$;

revoke all on function public.sitter_may_view_note_photo(text, text) from public;
revoke all on function public.sitter_may_view_note_photo(text, text) from anon;
revoke all on function public.sitter_may_view_note_photo(text, text) from authenticated;
grant execute on function public.sitter_may_view_note_photo(text, text) to service_role;

revoke all on function public.sitter_note_photo_paths(text) from public;
revoke all on function public.sitter_note_photo_paths(text) from anon;
revoke all on function public.sitter_note_photo_paths(text) from authenticated;
grant execute on function public.sitter_note_photo_paths(text) to service_role;

select
  b.id,
  b.public,
  b.file_size_limit,
  b.allowed_mime_types,
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'completions' and column_name = 'photo_path'
  ) as photo_path_column,
  (
    select count(*) from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname like 'notes_%'
  ) as note_policies,
  (
    select prosecdef from pg_proc
    where proname = 'note_photo_allowed' and pronamespace = 'public'::regnamespace
  ) as note_photo_allowed_definer,
  (
    select prosecdef from pg_proc
    where proname = 'photo_ticket_valid' and pronamespace = 'public'::regnamespace
  ) as photo_ticket_valid_definer,
  (
    select prosecdef from pg_proc
    where proname = 'sitter_may_view_note_photo' and pronamespace = 'public'::regnamespace
  ) as sitter_may_view_definer
from storage.buckets b
where b.id = 'notes';

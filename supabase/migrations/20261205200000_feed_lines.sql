-- Feed lines on a horse, private bag photos, and the picks stored on a low-feed alert.
-- Paste after 20261205190000_low_feed.sql. Safe to run again. This file is not run from the app.
-- Empty lines are not inserted. The phone cannot delete a line; it marks deleted_at.
-- The line cap lives in the app (FEED_LINE_CAP), not here.

create table if not exists public.low_feed_reports (
  id uuid primary key default gen_random_uuid(),
  barn_id uuid not null references public.barns (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  reporter_name text not null,
  picks jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  pushed_at timestamptz,
  cleared_at timestamptz
);

alter table public.low_feed_reports add column if not exists picks jsonb not null default '[]'::jsonb;

create table if not exists public.feed_lines (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  horse_id uuid not null references public.animals (id) on delete cascade,
  position integer not null default 0,
  text text not null,
  photo_0 text,
  photo_1 text,
  photo_2 text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  device_id text,
  constraint feed_lines_text_not_blank check (btrim(text) <> '')
);

alter table public.feed_lines enable row level security;
alter table public.feed_lines force row level security;

revoke all on table public.feed_lines from public;
revoke all on table public.feed_lines from anon;
revoke all on table public.feed_lines from authenticated;
grant select, insert, update on table public.feed_lines to authenticated;
revoke delete on table public.feed_lines from authenticated;

drop policy if exists feed_lines_read on public.feed_lines;
create policy feed_lines_read on public.feed_lines
  for select to authenticated
  using (public.is_member(barn_id));

drop policy if exists feed_lines_insert on public.feed_lines;
create policy feed_lines_insert on public.feed_lines
  for insert to authenticated
  with check (
    public.is_member(barn_id)
    and not public.barn_is_paused(barn_id)
  );

drop policy if exists feed_lines_update on public.feed_lines;
create policy feed_lines_update on public.feed_lines
  for update to authenticated
  using (public.is_member(barn_id) and not public.barn_is_paused(barn_id))
  with check (public.is_member(barn_id) and not public.barn_is_paused(barn_id));

drop trigger if exists feed_lines_reject_paused on public.feed_lines;
create trigger feed_lines_reject_paused
  before insert or update on public.feed_lines
  for each row execute function public.reject_paused_write();

create index if not exists feed_lines_horse
  on public.feed_lines (horse_id, position)
  where deleted_at is null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feed-photos', 'feed-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg'];

do $$
begin
  begin
    grant select, insert, update on storage.objects to authenticated;
  exception
    when insufficient_privilege then
      raise notice 'storage.objects grant skipped';
  end;
end $$;

create or replace function public.feed_photo_member(folder text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when folder ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_member(folder::uuid)
        or exists (
          select 1 from public.barns b
          where b.id = folder::uuid
            and b.owner_id = auth.uid()
        )
    else false
  end;
$$;

create or replace function public.feed_photo_write_allowed(folder text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.feed_photo_member(folder)
    and case
      when folder ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then not public.barn_is_paused(folder::uuid)
      else false
    end;
$$;

revoke all on function public.feed_photo_member(text) from public;
revoke all on function public.feed_photo_member(text) from anon;
grant execute on function public.feed_photo_member(text) to authenticated;

revoke all on function public.feed_photo_write_allowed(text) from public;
revoke all on function public.feed_photo_write_allowed(text) from anon;
grant execute on function public.feed_photo_write_allowed(text) to authenticated;

drop policy if exists feed_photos_select on storage.objects;
create policy feed_photos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'feed-photos'
    and public.feed_photo_member((storage.foldername(name))[1])
  );

drop policy if exists feed_photos_insert on storage.objects;
create policy feed_photos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'feed-photos'
    and public.feed_photo_write_allowed((storage.foldername(name))[1])
  );

drop policy if exists feed_photos_update on storage.objects;
create policy feed_photos_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'feed-photos'
    and public.feed_photo_write_allowed((storage.foldername(name))[1])
  )
  with check (
    bucket_id = 'feed-photos'
    and public.feed_photo_write_allowed((storage.foldername(name))[1])
  );

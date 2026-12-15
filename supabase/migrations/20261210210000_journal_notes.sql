-- Saved notes: one row for a horse, or one row for a day on Today.
-- Paste once into the SQL editor. Safe to run again. Not run from the app.
-- Adds a table only. Existing rows are not updated, deleted, or re-stamped.

create table if not exists public.journal_notes (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  horse_id uuid,
  note_date date not null,
  body text not null,
  author_id uuid,
  author_name text not null default '',
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  device_id text,
  constraint journal_notes_body_length check (char_length(body) between 1 and 4000)
);

alter table public.journal_notes enable row level security;
alter table public.journal_notes force row level security;

revoke all on table public.journal_notes from public;
revoke all on table public.journal_notes from anon;
revoke all on table public.journal_notes from authenticated;
grant select, insert, update on table public.journal_notes to authenticated;
revoke delete on table public.journal_notes from authenticated;

drop policy if exists journal_notes_read on public.journal_notes;
create policy journal_notes_read on public.journal_notes
  for select to authenticated
  using (public.is_member(barn_id));

drop policy if exists journal_notes_insert on public.journal_notes;
create policy journal_notes_insert on public.journal_notes
  for insert to authenticated
  with check (
    public.is_member(barn_id)
    and author_id = auth.uid()
  );

drop policy if exists journal_notes_update on public.journal_notes;
create policy journal_notes_update on public.journal_notes
  for update to authenticated
  using (public.is_member(barn_id))
  with check (public.is_member(barn_id));

-- The author may change the words. Only an owner or co-owner may set deleted_at.
create or replace function public.journal_note_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  co_owner boolean := false;
  has_co boolean := false;
begin
  if auth.uid() is null then
    return new;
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

drop trigger if exists journal_notes_guard on public.journal_notes;
create trigger journal_notes_guard
  before insert or update on public.journal_notes
  for each row execute function public.journal_note_guard();

drop trigger if exists journal_notes_reject_paused on public.journal_notes;
create trigger journal_notes_reject_paused
  before insert or update on public.journal_notes
  for each row execute function public.reject_paused_write();

drop trigger if exists keep_newer_updated_at on public.journal_notes;
create trigger keep_newer_updated_at
  before update on public.journal_notes
  for each row execute function public.ignore_older_update();

-- A sitter link can read notes and add one. It cannot change or remove one.
create or replace function public.sitter_journal_notes(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  link public.sitter_links%rowtype;
begin
  select * into link from public.sitter_links
  where token_hash = public.token_hash(p_token)
    and revoked_at is null
    and expires_at > now();
  if link.id is null then
    raise exception 'This sitter link is not active';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', n.id,
      'horseId', n.horse_id,
      'noteDate', n.note_date,
      'body', n.body,
      'authorName', n.author_name,
      'createdAt', n.created_at
    ) order by n.created_at desc)
    from public.journal_notes n
    where n.barn_id = link.barn_id
      and n.deleted_at is null
  ), '[]'::jsonb);
end;
$$;

create or replace function public.sitter_add_journal_note(
  p_token text,
  p_horse uuid,
  p_date date,
  p_body text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  link public.sitter_links%rowtype;
  new_id uuid := gen_random_uuid();
  clean text := btrim(coalesce(p_body, ''));
begin
  select * into link from public.sitter_links
  where token_hash = public.token_hash(p_token)
    and revoked_at is null
    and expires_at > now();
  if link.id is null then
    raise exception 'This sitter link is not active';
  end if;
  if char_length(clean) < 1 then
    raise exception 'Write the note before saving.';
  end if;
  if p_horse is not null and not exists (
    select 1 from public.animals
    where id = p_horse and barn_id = link.barn_id and deleted_at is null
  ) then
    raise exception 'That animal is not in this barn';
  end if;
  insert into public.journal_notes (
    id, barn_id, horse_id, note_date, body, author_id, author_name, created_at, updated_at, device_id
  ) values (
    new_id,
    link.barn_id,
    p_horse,
    coalesce(p_date, current_date),
    clean,
    auth.uid(),
    link.name,
    now(),
    now(),
    'sitter-link'
  );
  return new_id;
end;
$$;

revoke all on function public.sitter_journal_notes(text) from public;
revoke all on function public.sitter_add_journal_note(text, uuid, date, text) from public;
grant execute on function public.sitter_journal_notes(text) to anon, authenticated;
grant execute on function public.sitter_add_journal_note(text, uuid, date, text) to anon, authenticated;

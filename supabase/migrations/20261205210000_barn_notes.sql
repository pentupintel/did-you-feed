-- One paragraph of notes for the whole barn. Members can read it.
-- Owners and family can change it, unless the barn is paused.
-- Paste once into the SQL editor. Safe to run again. This file is not run from the app.
-- There is no delete. Clearing the text is an update.

create table if not exists public.barn_notes (
  barn_id uuid primary key references public.barns (id) on delete cascade,
  body text not null default '',
  edited_by uuid references auth.users (id) on delete set null,
  edited_name text not null default '',
  updated_at timestamptz not null default now(),
  constraint barn_notes_length check (char_length(body) <= 4000)
);

alter table public.barn_notes enable row level security;
alter table public.barn_notes force row level security;

revoke all on table public.barn_notes from public;
revoke all on table public.barn_notes from anon;
revoke all on table public.barn_notes from authenticated;
grant select, insert, update on table public.barn_notes to authenticated;
revoke delete on table public.barn_notes from authenticated;

drop policy if exists barn_notes_read on public.barn_notes;
create policy barn_notes_read on public.barn_notes
  for select to authenticated
  using (public.is_member(barn_id));

drop policy if exists barn_notes_insert on public.barn_notes;
create policy barn_notes_insert on public.barn_notes
  for insert to authenticated
  with check (
    public.is_member(barn_id)
    and not public.barn_is_paused(barn_id)
    and edited_by = auth.uid()
  );

drop policy if exists barn_notes_update on public.barn_notes;
create policy barn_notes_update on public.barn_notes
  for update to authenticated
  using (public.is_member(barn_id) and not public.barn_is_paused(barn_id))
  with check (
    public.is_member(barn_id)
    and not public.barn_is_paused(barn_id)
    and edited_by = auth.uid()
  );

drop trigger if exists barn_notes_reject_paused on public.barn_notes;
create trigger barn_notes_reject_paused
  before insert or update on public.barn_notes
  for each row execute function public.reject_paused_write();

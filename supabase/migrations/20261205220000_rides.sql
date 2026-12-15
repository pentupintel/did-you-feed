-- A ride log. Members can read and add. The person who logged it, or an owner, can change or soft-delete it.
-- Paste once into the SQL editor. Safe to run again. This file is not run from the app.
-- There is no hard delete, and a paused barn cannot write. Sitters have no access.

create table if not exists public.rides (
  id uuid primary key,
  barn_id uuid not null references public.barns (id) on delete cascade,
  horse_id uuid not null references public.animals (id) on delete cascade,
  rider_member_id uuid not null references public.members (id) on delete restrict,
  ridden_on date not null,
  ride_type text,
  ride_type_other text,
  minutes integer,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint rides_minutes_ok check (minutes is null or minutes > 0),
  constraint rides_type_ok check (ride_type is null or ride_type in ('arena', 'trail', 'lesson', 'barrels', 'other'))
);

alter table public.rides enable row level security;
alter table public.rides force row level security;

revoke all on table public.rides from public;
revoke all on table public.rides from anon;
revoke all on table public.rides from authenticated;
grant select, insert, update on table public.rides to authenticated;
revoke delete on table public.rides from authenticated;

drop policy if exists rides_read on public.rides;
create policy rides_read on public.rides
  for select to authenticated
  using (public.is_member(barn_id));

drop policy if exists rides_insert on public.rides;
create policy rides_insert on public.rides
  for insert to authenticated
  with check (
    public.is_member(barn_id)
    and not public.barn_is_paused(barn_id)
    and created_by = auth.uid()
    and exists (
      select 1 from public.members m
      where m.id = rider_member_id
        and m.barn_id = barn_id
        and m.removed_at is null
    )
  );

drop policy if exists rides_update on public.rides;
create policy rides_update on public.rides
  for update to authenticated
  using (
    public.is_member(barn_id)
    and not public.barn_is_paused(barn_id)
    and (created_by = auth.uid() or public.is_owner(barn_id))
  )
  with check (
    public.is_member(barn_id)
    and not public.barn_is_paused(barn_id)
    and (created_by = auth.uid() or public.is_owner(barn_id))
  );

drop trigger if exists rides_reject_paused on public.rides;
create trigger rides_reject_paused
  before insert or update on public.rides
  for each row execute function public.reject_paused_write();

create index if not exists rides_barn_day
  on public.rides (barn_id, ridden_on)
  where deleted_at is null;

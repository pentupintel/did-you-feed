-- Build 127: record app opens per signed-in member per barn (home screen yes/no, device type, last opened).
-- Additive. Five nullable/defaulted columns on public.members plus one SECURITY DEFINER function.
-- No policy changes, no backfill, no raw user agent stored. Existing rows stay NULL / ever_standalone = false
-- until that person opens the app on build 127 or later.
--
-- Why a function: members UPDATE is owner-only (members_update: is_owner(barn_id)), so helpers and sitters
-- cannot write their own row directly. public.record_app_open runs as its owner and updates ONLY the
-- caller's own live member row (user_id = auth.uid()) in the given barn.
--
-- NOT APPLIED. Apply only after Caroline approves. The app works without it: if the function is missing,
-- the call fails quietly (PGRST202 / 42883) and nothing else changes.

alter table public.members
  add column if not exists last_opened_at timestamptz,
  add column if not exists last_open_standalone boolean,
  add column if not exists ever_standalone boolean not null default false,
  add column if not exists last_device text,
  add column if not exists first_standalone_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'members_last_device_check') then
    alter table public.members
      add constraint members_last_device_check
      check (last_device is null or last_device in ('iphone', 'android', 'desktop', 'other'));
  end if;
end $$;

comment on column public.members.last_opened_at is 'Last time this member opened the app in this barn (throttled to about once per 10 minutes). Build 127.';
comment on column public.members.last_open_standalone is 'Whether the most recent recorded open was from the home-screen app. Build 127.';
comment on column public.members.ever_standalone is 'True once this member has opened the app from the home screen at least once. Build 127.';
comment on column public.members.last_device is 'Device type of the most recent recorded open: iphone, android, desktop or other. No raw user agent. Build 127.';
comment on column public.members.first_standalone_at is 'First time this member opened the app from the home screen. Build 127.';

create or replace function public.record_app_open(p_barn_id uuid, p_standalone boolean, p_device text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  standalone boolean := coalesce(p_standalone, false);
  device text := case when p_device in ('iphone', 'android', 'desktop', 'other') then p_device else 'other' end;
begin
  if uid is null or p_barn_id is null then
    return;
  end if;

  update public.members m
     set last_opened_at = now(),
         last_open_standalone = standalone,
         last_device = device,
         ever_standalone = coalesce(m.ever_standalone, false) or standalone,
         first_standalone_at = case
           when standalone and m.first_standalone_at is null then now()
           else m.first_standalone_at
         end
   where m.barn_id = p_barn_id
     and m.user_id = uid
     and m.removed_at is null
     and (m.ends_at is null or m.ends_at > now())
     -- Throttle: skip when the last recorded open is under 10 minutes old and nothing changed.
     and not (
       m.last_opened_at is not null
       and m.last_opened_at > now() - interval '10 minutes'
       and m.last_open_standalone is not distinct from standalone
       and m.last_device is not distinct from device
     );
end;
$$;

revoke all on function public.record_app_open(uuid, boolean, text) from public;
revoke all on function public.record_app_open(uuid, boolean, text) from anon;
grant execute on function public.record_app_open(uuid, boolean, text) to authenticated;

comment on function public.record_app_open(uuid, boolean, text) is
  'Records that the signed-in caller opened the app in p_barn_id. Updates only their own member row. Throttled to 10 minutes unless home-screen state or device changed. Build 127.';

-- Pause a barn after its free month when nobody is paying.
-- Paste once into the SQL editor. Safe to run again.
-- The switch is off. Nothing changes until it is turned on:
--   update public.app_settings set barn_pause = true where id = 'app';
-- Turning it off again:
--   update public.app_settings set barn_pause = false where id = 'app';
-- Reads stay open. Writes by signed-in people stop. Rows are not deleted.
-- Service-role jobs (billing, cron) are not blocked.

create table if not exists public.app_settings (
  id text primary key,
  barn_pause boolean not null default false
);

insert into public.app_settings (id, barn_pause)
values ('app', false)
on conflict (id) do nothing;

alter table public.app_settings enable row level security;

drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings
  for select to anon, authenticated
  using (id = 'app');

revoke all on table public.app_settings from public;
revoke insert, update, delete on table public.app_settings from anon, authenticated;
grant select on table public.app_settings to anon, authenticated;

create or replace function public.barn_pause_enabled()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select barn_pause from public.app_settings where id = 'app'), false);
$$;

create or replace function public.barn_is_paused(bid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  st text;
  period timestamptz;
  trial_end timestamptz := timestamptz '2027-01-01 00:00:00 America/New_York';
begin
  if bid is null or not public.barn_pause_enabled() then
    return false;
  end if;
  select status, current_period_end into st, period
  from public.barn_billing
  where barn_id = bid;
  if st in ('active', 'trialing') then
    return false;
  end if;
  if period is not null and now() < period then
    return false;
  end if;
  if period is not null then
    return now() >= period;
  end if;
  return now() >= trial_end;
end;
$$;

create or replace function public.reject_paused_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  bid uuid;
begin
  if auth.uid() is null then
    return new;
  end if;
  bid := coalesce(new.barn_id, old.barn_id);
  if public.barn_is_paused(bid) then
    raise exception 'This barn is paused';
  end if;
  return new;
end;
$$;

create or replace function public.sitter_barn_paused(p_token text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  bid uuid;
begin
  select barn_id into bid
  from public.sitter_links
  where token_hash = public.token_hash(p_token)
    and revoked_at is null
    and expires_at > now();
  if bid is null then
    return false;
  end if;
  return public.barn_is_paused(bid);
end;
$$;

revoke all on function public.barn_pause_enabled() from public;
revoke all on function public.barn_is_paused(uuid) from public;
revoke all on function public.sitter_barn_paused(text) from public;
grant execute on function public.barn_pause_enabled() to anon, authenticated;
grant execute on function public.barn_is_paused(uuid) to anon, authenticated;
grant execute on function public.sitter_barn_paused(text) to anon, authenticated;

do $$
declare
  rel text;
begin
  foreach rel in array array[
    'animals',
    'people',
    'tasks',
    'events',
    'completions',
    'chips',
    'notices',
    'task_assignments'
  ]
  loop
    if to_regclass('public.' || rel) is null then
      continue;
    end if;
    execute format('drop trigger if exists %I on public.%I', rel || '_reject_paused', rel);
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.reject_paused_write()',
      rel || '_reject_paused',
      rel
    );
  end loop;
end $$;

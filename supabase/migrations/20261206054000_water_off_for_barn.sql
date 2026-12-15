-- Anyone in the barn can see an open hose reminder and mark the water off.
-- Not applied from the app. Paste this when shipping the water card. Safe to run again.

alter table public.water_reminders
  add column if not exists started_by text;

drop policy if exists water_reminders_read on public.water_reminders;
create policy water_reminders_read on public.water_reminders
  for select to authenticated
  using (public.is_member(barn_id));

create or replace function public.resolve_water_reminder(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  bid uuid;
begin
  select barn_id into bid
  from public.water_reminders
  where id = p_id
    and deleted_at is null
    and answered_at is null;
  if bid is null then
    return;
  end if;
  if not public.is_member(bid) then
    raise exception 'not allowed';
  end if;
  update public.water_reminders
  set answered_at = now()
  where id = p_id
    and answered_at is null
    and deleted_at is null;
end;
$$;

revoke all on function public.resolve_water_reminder(uuid) from public;
revoke all on function public.resolve_water_reminder(uuid) from anon;
grant execute on function public.resolve_water_reminder(uuid) to authenticated;

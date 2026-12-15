-- A low-feed report. The edge function writes it. Members can read it.
-- "Got feed" only clears the banner. Paste once into the SQL editor. Not run from the app.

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

alter table public.low_feed_reports enable row level security;
alter table public.low_feed_reports force row level security;

revoke all on table public.low_feed_reports from public;
revoke all on table public.low_feed_reports from anon;
revoke all on table public.low_feed_reports from authenticated;
grant select on table public.low_feed_reports to authenticated;

drop policy if exists low_feed_read on public.low_feed_reports;
create policy low_feed_read on public.low_feed_reports
  for select to authenticated
  using (public.is_member(barn_id));

create index if not exists low_feed_reports_barn_open
  on public.low_feed_reports (barn_id, created_at desc)
  where cleared_at is null;

create or replace function public.clear_low_feed(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  bid uuid;
begin
  select barn_id into bid from public.low_feed_reports where id = p_id and cleared_at is null;
  if bid is null or not public.is_member(bid) then
    raise exception 'not allowed';
  end if;
  update public.low_feed_reports
  set cleared_at = now()
  where id = p_id
    and cleared_at is null;
end;
$$;

revoke all on function public.clear_low_feed(uuid) from public;
grant execute on function public.clear_low_feed(uuid) to authenticated;

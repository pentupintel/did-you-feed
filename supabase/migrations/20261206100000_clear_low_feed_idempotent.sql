-- Got feed can clear an id the server never stored. That is done, not an error.
-- Not allowed only when the open row belongs to a barn this person is not in.
-- Not applied from the app. Paste into the SQL editor. Safe to run again.

create or replace function public.clear_low_feed(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  bid uuid;
begin
  select barn_id into bid
  from public.low_feed_reports
  where id = p_id
    and cleared_at is null;
  if bid is null then
    return;
  end if;
  if not public.is_member(bid) then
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

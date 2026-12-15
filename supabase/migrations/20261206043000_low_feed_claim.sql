-- Serialize a low-feed report so two overlapping calls insert once and push once.
-- The report id is the existing primary key. This function is the lock around the 30-minute quiet check.
-- Not applied from the app. Paste into the SQL editor when the low-feed function is deployed.
-- Safe to run again.

create or replace function public.claim_low_feed_report(
  p_id uuid,
  p_barn uuid,
  p_user uuid,
  p_name text,
  p_picks jsonb,
  p_quiet_seconds integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  existing public.low_feed_reports%rowtype;
  recent public.low_feed_reports%rowtype;
begin
  if p_quiet_seconds is null or p_quiet_seconds < 1 then
    p_quiet_seconds := 1800;
  end if;
  perform pg_advisory_xact_lock(hashtext('low-feed:' || p_barn::text));

  select * into existing from public.low_feed_reports where id = p_id;
  if found then
    if existing.pushed_at is null then
      update public.low_feed_reports
      set pushed_at = now()
      where id = p_id
        and pushed_at is null;
      return jsonb_build_object('status', 'push', 'id', existing.id);
    end if;
    return jsonb_build_object('status', 'duplicate', 'id', existing.id);
  end if;

  select * into recent
  from public.low_feed_reports
  where barn_id = p_barn
    and pushed_at is not null
    and pushed_at > now() - make_interval(secs => p_quiet_seconds)
  order by pushed_at desc
  limit 1;

  if found then
    return jsonb_build_object('status', 'quiet', 'id', recent.id);
  end if;

  insert into public.low_feed_reports (id, barn_id, user_id, reporter_name, picks, pushed_at)
  values (
    p_id,
    p_barn,
    p_user,
    coalesce(nullif(btrim(p_name), ''), 'Someone'),
    coalesce(p_picks, '[]'::jsonb),
    now()
  );

  return jsonb_build_object('status', 'push', 'id', p_id);
exception
  when unique_violation then
    return jsonb_build_object('status', 'duplicate', 'id', p_id);
end;
$$;

revoke all on function public.claim_low_feed_report(uuid, uuid, uuid, text, jsonb, integer) from public;
revoke all on function public.claim_low_feed_report(uuid, uuid, uuid, text, jsonb, integer) from anon;
revoke all on function public.claim_low_feed_report(uuid, uuid, uuid, text, jsonb, integer) from authenticated;

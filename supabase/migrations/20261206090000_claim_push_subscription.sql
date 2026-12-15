-- One phone endpoint belongs to whoever is signed in.
-- A direct upsert fails row-level security when that endpoint is still owned by the previous account.
-- Not applied from the app. Paste into the SQL editor. Safe to run again.
-- The existing push_own policy stays as it is. This function is the only way to take over an endpoint.

create or replace function public.claim_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_barn uuid,
  p_device_label text default ''
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in before turning on notices.';
  end if;
  if p_endpoint is null or btrim(p_endpoint) = '' or p_p256dh is null or btrim(p_p256dh) = '' or p_auth is null or btrim(p_auth) = '' then
    raise exception 'This phone could not turn on notices.';
  end if;
  if p_barn is null or not public.is_member(p_barn) then
    raise exception 'Sign in before turning on notices.';
  end if;

  delete from public.push_subscriptions
  where endpoint = p_endpoint
    and user_id <> uid;

  insert into public.push_subscriptions (user_id, barn_id, endpoint, p256dh, auth, device_label)
  values (uid, p_barn, p_endpoint, p_p256dh, p_auth, coalesce(p_device_label, ''))
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        barn_id = excluded.barn_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        device_label = excluded.device_label;
end;
$$;

revoke all on function public.claim_push_subscription(text, text, text, uuid, text) from public;
revoke all on function public.claim_push_subscription(text, text, text, uuid, text) from anon;
grant execute on function public.claim_push_subscription(text, text, text, uuid, text) to authenticated;

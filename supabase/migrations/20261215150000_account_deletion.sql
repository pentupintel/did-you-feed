-- Build 128: in-app account deletion (Apple 5.1.1(v), Google Play account deletion policy).
-- NOT APPLIED. Apply only after Caroline approves. Additive: one new table, one new function. No existing table is altered
-- and no existing function or policy is touched.
--
-- The app calls the edge function delete-account (not deployed yet). That function cancels any Stripe subscription first,
-- then calls this database function with the service role, then bans and scrubs the Auth login (the Auth API does that part).
-- Until both are deployed, the app shows "Account deletion isn't switched on yet. Email hello@didyoufeed.com."
--
-- RULES
--  * SOFT-DELETE ONLY for barn data. This function never DELETEs from a barn table (animals, tasks, completions, events, photos...).
--    The one approved exception is the 90-day purge of barns closed by this flow. It lives in migration 20261215160000_deletion_purge.sql,
--    not here, and it only touches barns recorded in account_deletions.
--  * NEVER delete the auth.users row. members.user_id, barns.owner_id and others are ON DELETE CASCADE from auth.users,
--    so deleting the login would wipe barns and members. The edge function bans + scrubs the login instead.
--  * Only login/identity side tables are cleaned: owner_logins (deleted), family_logins (scrubbed), login_recovery_emails,
--    recovery_codes, push_subscriptions (deleted), feedback contact fields and recovery_attempts for the username (cleared).
--
-- Audit table: no names, no emails, no usernames. Only ids and timestamps, so it can be kept as a record that a deletion happened.

create table if not exists public.account_deletions (
  user_id uuid primary key,
  requested_at timestamptz not null default now(),
  was_primary_owner boolean not null default false,
  barn_ids uuid[] not null default '{}',
  memberships_removed integer not null default 0,
  helper_logins_disabled integer not null default 0,
  helper_user_ids uuid[] not null default '{}',
  history_scrubbed boolean not null default true,
  stripe_action text,
  auth_scrubbed_at timestamptz
);

comment on table public.account_deletions is 'Build 128. One row per deleted account: ids and timestamps only, no personal details. auth_scrubbed_at stays null until the edge function has banned and scrubbed the login, so a half-finished deletion is easy to find.';

alter table public.account_deletions enable row level security;
revoke all on table public.account_deletions from public, anon, authenticated;

create or replace function public.delete_account_data(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  owned uuid[] := '{}';
  my_member_ids uuid[] := '{}';
  was_primary boolean := false;
  removed_count integer := 0;
  helper_ids uuid[] := '{}';
  helper_count integer := 0;
  owner_name text;
  scrubbed boolean := true;
  stamp timestamptz := now();
  former constant text := 'Former helper';
begin
  if p_user is null then
    raise exception 'Missing user';
  end if;

  -- Barns this person is the primary owner of (not already closed).
  select coalesce(array_agg(distinct b.id), '{}') into owned
    from public.barns b
   where b.deleted_at is null
     and (
       b.owner_id = p_user
       or exists (
         select 1 from public.members m
          where m.barn_id = b.id and m.user_id = p_user and m.role = 'owner' and m.removed_at is null
       )
     );
  was_primary := coalesce(array_length(owned, 1), 0) > 0;

  select coalesce(array_agg(m.id), '{}') into my_member_ids from public.members m where m.user_id = p_user;
  select count(*) into removed_count from public.members m where m.user_id = p_user and m.removed_at is null;

  -- 1. Closing the barn (soft): barn hidden, every member removed, sitter links and open invites revoked.
  if was_primary then
    update public.barns set deleted_at = stamp, updated_at = stamp where id = any(owned);

    update public.sitter_links set revoked_at = stamp where barn_id = any(owned) and revoked_at is null;
    update public.invites set revoked_at = stamp where barn_id = any(owned) and revoked_at is null and accepted_by is null;

    -- Helper and sitter logins that only belong to these barns are turned off, same as when an owner removes someone.
    -- A login that is also live in another barn is left alone.
    with turned_off as (
      update public.family_logins f
         set disabled_at = stamp
       where f.barn_id = any(owned)
         and f.disabled_at is null
         and f.user_id <> p_user
         and not exists (
           select 1 from public.members live
            where live.user_id = f.user_id
              and live.removed_at is null
              and (live.ends_at is null or live.ends_at > stamp)
              and live.barn_id <> all(owned)
         )
      returning f.user_id
    )
    select coalesce(array_agg(distinct user_id), '{}'), count(*) into helper_ids, helper_count from turned_off;

    update public.members set removed_at = stamp where barn_id = any(owned) and removed_at is null;
  end if;

  -- 2. Leaving every other barn (soft): the membership row stays, marked removed.
  update public.members set removed_at = stamp where user_id = p_user and removed_at is null;

  -- 3. Names on history this person created, in barns that keep running. Rows are kept; only the name text changes.
  --    Wrapped so a surprise (a trigger, a missing column) can never block the deletion itself.
  begin
    update public.completions set person_name = former, updated_at = stamp
      where created_by = p_user and barn_id <> all(owned) and person_name is distinct from former;
    update public.journal_notes set author_name = former, updated_at = stamp
      where author_id = p_user and barn_id <> all(owned) and author_name is distinct from former;
    update public.barn_notes set edited_name = former, updated_at = stamp
      where edited_by = p_user and barn_id <> all(owned) and edited_name is distinct from former;
    update public.projects set author_name = former, updated_at = stamp
      where author_id = p_user and barn_id <> all(owned) and author_name is distinct from former;
    update public.projects set done_by_name = former, updated_at = stamp
      where done_by_id = p_user and barn_id <> all(owned) and done_by_name is distinct from former;
    update public.project_signups set person_name = former, updated_at = stamp
      where user_id = p_user and barn_id <> all(owned) and person_name is distinct from former;
    update public.low_feed_reports set reporter_name = former
      where user_id = p_user and barn_id <> all(owned) and reporter_name is distinct from former;
    update public.rides set rider_name = former, updated_at = stamp
      where rider_member_id = any(my_member_ids) and barn_id <> all(owned) and rider_name is distinct from former;
  exception when others then
    scrubbed := false;
  end;

  -- 4. This person's own name on their member rows (hidden now that they are removed).
  update public.members set name = 'Deleted account' where user_id = p_user;

  -- 5. Pending water reminders for this login stop (soft).
  update public.water_reminders set deleted_at = stamp where user_id = p_user and deleted_at is null;

  -- 6. Login and identity side tables.
  select username into owner_name from public.owner_logins where user_id = p_user;
  delete from public.owner_logins where user_id = p_user;
  if owner_name is not null then
    delete from public.recovery_attempts where lower(username) = lower(owner_name);
  end if;
  update public.family_logins
     set disabled_at = coalesce(disabled_at, stamp),
         name = 'Deleted account',
         username = null,
         email = 'deleted-' || user_id::text || '@deleted.didyoufeed.invalid'
   where user_id = p_user;
  delete from public.login_recovery_emails where user_id = p_user;
  delete from public.recovery_codes where user_id = p_user;
  delete from public.push_subscriptions where user_id = p_user;
  update public.feedback set contact = null, user_agent = null where user_id = p_user;

  -- 7. Audit row (ids only). Safe to run twice.
  insert into public.account_deletions (user_id, requested_at, was_primary_owner, barn_ids, memberships_removed, helper_logins_disabled, helper_user_ids, history_scrubbed)
  values (p_user, stamp, was_primary, owned, removed_count, helper_count, helper_ids, scrubbed)
  on conflict (user_id) do update
    set history_scrubbed = excluded.history_scrubbed and public.account_deletions.history_scrubbed;

  return jsonb_build_object(
    'wasPrimaryOwner', was_primary,
    'barnIds', to_jsonb(owned),
    'membershipsRemoved', removed_count,
    'helperUserIds', to_jsonb(helper_ids),
    'historyScrubbed', scrubbed
  );
end;
$$;

revoke all on function public.delete_account_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_data(uuid) to service_role;

comment on function public.delete_account_data(uuid) is
  'Build 128. Soft-deletes what an account owns and removes its login side data. Never touches auth.users and never hard-deletes barn data. Service role only (called by the delete-account edge function).';

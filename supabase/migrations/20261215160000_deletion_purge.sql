-- Build 128: 90-day permanent erase of barns closed through account deletion.
-- NOT APPLIED. Apply only after Caroline approves, and only after 20261215150000_account_deletion.sql.
--
-- Approved by Caroline Dec 15, 2026: data from a deleted account or closed barn is permanently erased 90 days after the deletion.
-- This is the ONE exception to the app's soft-delete-only rule. It applies only to:
--   * barns closed by the delete-account flow (listed in account_deletions.barn_ids AND barns.deleted_at = account_deletions.requested_at,
--     the exact timestamp that flow stamps), and
--   * the scrubbed logins from that flow (the person's own login, and helper logins the flow turned off).
-- It never touches a running barn, a barn soft-deleted any other way, or a barn with a live member.
--
-- Pieces:
--   1. SQL functions below (service role only). They find what is due, erase database rows, and log counts.
--   2. The edge function purge-deleted-accounts (not deployed). It removes the barn's photos through the Storage API first
--      (Supabase blocks DELETE on storage.objects from SQL), then calls these functions, then deletes the Auth login through the Auth API.
--   3. A daily cron job (supabase/ops/20261215_cron_purge_deleted_accounts.sql, not run).
--   4. A safety switch: the edge function only reports what is due unless the function secret PURGE_ENABLED=true.
--
-- Stripe billing rows are kept: barn_billing cascades from barns, so each barn's row is copied to billing_archive first
-- (ids, status, dates only; barn_billing has no name, email or card data). Stripe keeps invoices and amounts.

alter table public.account_deletions
  add column if not exists purged_barn_ids uuid[] not null default '{}',
  add column if not exists barns_purged_at timestamptz,
  add column if not exists login_erased_at timestamptz;

create table if not exists public.billing_archive (
  barn_id uuid primary key,
  stripe_customer_id text,
  stripe_subscription_id text,
  status text,
  current_period_end timestamptz,
  cancel_at_period_end boolean,
  billing_updated_at timestamptz,
  archived_at timestamptz not null default now()
);
comment on table public.billing_archive is 'Build 128. Kept for tax and accounting after a barn is purged: Stripe ids, status and dates only. No names, emails or card data.';

create table if not exists public.deletion_purge_log (
  id bigserial primary key,
  ran_at timestamptz not null default now(),
  kind text not null check (kind in ('barn', 'login', 'login_kept')),
  ref_id uuid,
  counts jsonb not null default '{}'::jsonb
);
comment on table public.deletion_purge_log is 'Build 128. One row per purged barn or erased login: row counts only. No names, emails or usernames.';

alter table public.billing_archive enable row level security;
alter table public.deletion_purge_log enable row level security;
revoke all on table public.billing_archive from public, anon, authenticated;
revoke all on table public.deletion_purge_log from public, anon, authenticated;

create or replace function public.deletion_retention()
returns interval
language sql
immutable
as $$ select interval '90 days' $$;

-- Is this barn due? Every purge function re-checks this, so a bug or a bad call cannot erase anything else.
create or replace function public.purge_barn_is_due(p_barn uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.barns b
      join public.account_deletions ad on b.id = any(ad.barn_ids)
     where b.id = p_barn
       and b.deleted_at is not null
       and b.deleted_at = ad.requested_at
       and b.deleted_at < now() - public.deletion_retention()
       and not exists (select 1 from public.members m where m.barn_id = b.id and m.removed_at is null)
  );
$$;

create or replace function public.purge_candidates(p_limit integer default 10)
returns table (barn_id uuid, ticket_ids uuid[])
language sql
stable
security definer
set search_path = public
as $$
  select b.id,
         coalesce((select array_agg(t.id) from public.photo_tickets t where t.barn_id = b.id), '{}'::uuid[])
    from public.barns b
   where b.deleted_at is not null
     and b.deleted_at < now() - public.deletion_retention()
     and public.purge_barn_is_due(b.id)
   order by b.deleted_at
   limit greatest(coalesce(p_limit, 10), 0);
$$;

-- Erase one due barn: keep a billing archive row, delete every row that belongs to it, log counts.
-- Safe to call twice: the second call finds nothing due and returns {"skipped": true}.
create or replace function public.purge_barn(p_barn uuid, p_storage_removed integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rel record;
  n bigint;
  counts jsonb := '{}'::jsonb;
begin
  if p_barn is null or not public.purge_barn_is_due(p_barn) then
    return jsonb_build_object('skipped', true);
  end if;

  -- Counts first (names of tables and numbers only), for the log.
  for rel in
    select c.relname::text as tbl
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace s on s.oid = c.relnamespace
     where s.nspname = 'public' and c.relkind in ('r', 'p')
       and a.attname = 'barn_id' and not a.attisdropped
       and c.relname not in ('barns', 'billing_archive', 'deletion_purge_log')
     order by c.relname
  loop
    execute format('select count(*) from public.%I where barn_id = $1', rel.tbl) into n using p_barn;
    if n > 0 then counts := counts || jsonb_build_object(rel.tbl, n); end if;
  end loop;

  -- Billing: ids, status and dates only, kept for accounting.
  insert into public.billing_archive (barn_id, stripe_customer_id, stripe_subscription_id, status, current_period_end, cancel_at_period_end, billing_updated_at)
  select bb.barn_id, bb.stripe_customer_id, bb.stripe_subscription_id, bb.status, bb.current_period_end, bb.cancel_at_period_end, bb.updated_at
    from public.barn_billing bb
   where bb.barn_id = p_barn
  on conflict (barn_id) do nothing;

  -- Other people's feedback is kept; it only loses the link to the erased barn (that foreign key has no cascade).
  update public.feedback set barn_id = null where barn_id = p_barn;
  -- rides -> members is RESTRICT, so rides go before the barn cascade removes members.
  delete from public.rides where barn_id = p_barn;
  -- Everything else with a foreign key to this barn cascades from this one delete.
  delete from public.barns where id = p_barn;

  -- Tables that hold barn_id without a foreign key (for example backup copies) do not cascade. Delete those rows too.
  for rel in
    select c.relname::text as tbl
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace s on s.oid = c.relnamespace
     where s.nspname = 'public' and c.relkind in ('r', 'p')
       and a.attname = 'barn_id' and not a.attisdropped
       and c.relname not in ('barns', 'billing_archive', 'deletion_purge_log', 'feedback')
       and not exists (
         select 1 from pg_constraint k
          where k.conrelid = c.oid and k.contype = 'f' and k.confrelid = 'public.barns'::regclass
       )
  loop
    execute format('delete from public.%I where barn_id = $1', rel.tbl) using p_barn;
  end loop;

  update public.account_deletions ad
     set purged_barn_ids = array_append(ad.purged_barn_ids, p_barn),
         barns_purged_at = case
           when cardinality(array_append(ad.purged_barn_ids, p_barn)) >= cardinality(ad.barn_ids) then now()
           else ad.barns_purged_at
         end
   where p_barn = any(ad.barn_ids) and not (p_barn = any(ad.purged_barn_ids));

  insert into public.deletion_purge_log (kind, ref_id, counts)
  values ('barn', p_barn, counts || jsonb_build_object('storage_objects', coalesce(p_storage_removed, 0)));

  return jsonb_build_object('skipped', false, 'counts', counts);
end;
$$;

-- Logins that may be erased: the deleted person's own scrubbed login, and helper logins the flow turned off.
create or replace function public.purge_login_candidates()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select distinct x.u
    from (
      select ad.user_id as u
        from public.account_deletions ad
       where ad.requested_at < now() - public.deletion_retention()
         and ad.auth_scrubbed_at is not null
         and ad.login_erased_at is null
      union all
      select unnest(ad.helper_user_ids)
        from public.account_deletions ad
       where ad.requested_at < now() - public.deletion_retention()
    ) x
   where exists (select 1 from auth.users au where au.id = x.u);
$$;

-- Step before deleting a login in the Auth API. Erases that login's feedback rows, then answers: may the login be deleted?
-- It answers false while any running barn still points at the login. Deleting it then would cascade into that barn's history
-- (rides, low-feed reports, member rows), which must stay. That login stays as an anonymous stub: placeholder email, random
-- password, no name, banned.
create or replace function public.purge_login_prepare(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  fk record;
  hit boolean;
  fb bigint;
begin
  if p_user is null or not exists (
    select 1 from public.account_deletions ad
     where ad.requested_at < now() - public.deletion_retention()
       and (
         (ad.user_id = p_user and ad.auth_scrubbed_at is not null)
         or p_user = any(ad.helper_user_ids)
       )
       -- the closed barns must already be gone (a restored or unpurged barn keeps its people)
       and not exists (select 1 from public.barns b where b.id = any(ad.barn_ids))
  ) then
    return false;
  end if;

  delete from public.feedback where user_id = p_user;
  get diagnostics fb = row_count;

  for fk in
    select c.conrelid::regclass::text as tbl, a.attname::text as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
     where c.contype = 'f'
       and c.confrelid = 'auth.users'::regclass
       and c.connamespace = 'public'::regnamespace
       and c.confdeltype <> 'n'
  loop
    execute format('select exists (select 1 from %s where %I = $1)', fk.tbl, fk.col) into hit using p_user;
    if hit then
      insert into public.deletion_purge_log (kind, ref_id, counts)
      select 'login_kept', p_user, jsonb_build_object('feedback_deleted', fb)
       where not exists (select 1 from public.deletion_purge_log l where l.kind = 'login_kept' and l.ref_id = p_user);
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- Call after the Auth API deleted the login.
create or replace function public.purge_login_done(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.account_deletions set login_erased_at = now() where user_id = p_user and login_erased_at is null;
  insert into public.deletion_purge_log (kind, ref_id, counts) values ('login', p_user, '{}'::jsonb);
end;
$$;

revoke all on function public.deletion_retention() from public, anon, authenticated;
revoke all on function public.purge_barn_is_due(uuid) from public, anon, authenticated;
revoke all on function public.purge_candidates(integer) from public, anon, authenticated;
revoke all on function public.purge_barn(uuid, integer) from public, anon, authenticated;
revoke all on function public.purge_login_candidates() from public, anon, authenticated;
revoke all on function public.purge_login_prepare(uuid) from public, anon, authenticated;
revoke all on function public.purge_login_done(uuid) from public, anon, authenticated;
grant execute on function public.deletion_retention() to service_role;
grant execute on function public.purge_barn_is_due(uuid) to service_role;
grant execute on function public.purge_candidates(integer) to service_role;
grant execute on function public.purge_barn(uuid, integer) to service_role;
grant execute on function public.purge_login_candidates() to service_role;
grant execute on function public.purge_login_prepare(uuid) to service_role;
grant execute on function public.purge_login_done(uuid) to service_role;

comment on function public.purge_barn(uuid, integer) is
  'Build 128. Permanently erases ONE barn that account deletion closed more than 90 days ago. Re-checks eligibility itself. Service role only.';

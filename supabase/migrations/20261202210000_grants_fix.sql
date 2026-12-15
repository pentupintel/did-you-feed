-- Did You Feed? Fix "permission denied for table members".
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again. It does not turn off row level security.
-- anon can call the sitter functions only. It cannot read or write tables.

grant usage on schema public to authenticated;
grant usage on schema public to anon;

-- Tables created in the SQL editor do not inherit API grants.
-- Take table access away from anon, then give authenticated only what the app uses.
-- Row policies still decide which rows those commands may touch.

do $$
declare
  t text;
begin
  foreach t in array array[
    'barns',
    'members',
    'invites',
    'sitter_links',
    'animals',
    'people',
    'tasks',
    'events',
    'completions',
    'chips',
    'notices',
    'alert_marks',
    'push_subscriptions',
    'photo_tickets'
  ]
  loop
    execute format('revoke all on table public.%I from anon', t);
    execute format('revoke all on table public.%I from public', t);
  end loop;
end $$;

grant select, insert, update on table public.barns to authenticated;
revoke all on table public.members from anon;
grant select, insert, update on table public.members to authenticated;
grant select on table public.invites to authenticated;
grant select on table public.sitter_links to authenticated;
grant select, insert, update, delete on table public.animals to authenticated;
grant select, insert, update, delete on table public.people to authenticated;
grant select, insert, update, delete on table public.tasks to authenticated;
grant select, insert, update, delete on table public.events to authenticated;
grant select, insert, update, delete on table public.completions to authenticated;
grant select, insert, update, delete on table public.chips to authenticated;
grant select, insert, update on table public.notices to authenticated;
grant select, insert, update, delete on table public.alert_marks to authenticated;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;

-- The alert job uses the service role. It still cannot be called from the app.
grant select, insert, update, delete on table
  public.barns,
  public.members,
  public.invites,
  public.sitter_links,
  public.animals,
  public.people,
  public.tasks,
  public.events,
  public.completions,
  public.chips,
  public.notices,
  public.alert_marks,
  public.push_subscriptions,
  public.photo_tickets
to service_role;

grant usage, select on all sequences in schema public to authenticated;
grant usage, select on all sequences in schema public to service_role;
revoke all on all sequences in schema public from anon;

-- Later tables created by postgres in this schema follow the same rule.
alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges for role postgres in schema public
  grant usage, select on sequences to authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on tables from anon;

-- The owner must be able to see the barn row she just created, before the
-- members row exists. Otherwise signup inserts the barn and then cannot
-- attach her as owner. Membership is still required for everyone else.
drop policy if exists barns_select on public.barns;
create policy barns_select on public.barns for select to authenticated
  using (public.is_member(id) or owner_id = auth.uid());

alter table public.barns enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.sitter_links enable row level security;
alter table public.animals enable row level security;
alter table public.people enable row level security;
alter table public.tasks enable row level security;
alter table public.events enable row level security;
alter table public.completions enable row level security;
alter table public.chips enable row level security;
alter table public.notices enable row level security;
alter table public.alert_marks enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.photo_tickets enable row level security;

-- Policies call these as the signed-in user, so that user needs execute.
-- The functions themselves run as the owner and still ignore removed members.
revoke all on function public.is_member(uuid) from public;
revoke all on function public.is_owner(uuid) from public;
revoke all on function public.is_member(uuid) from anon;
revoke all on function public.is_owner(uuid) from anon;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_owner(uuid) to authenticated;

revoke all on function public.token_hash(text) from public;
revoke all on function public.token_hash(text) from anon;
revoke all on function public.token_hash(text) from authenticated;
revoke all on function public.animal_cap() from public;
revoke all on function public.animal_cap() from anon;
revoke all on function public.animal_cap() from authenticated;
revoke all on function public.enforce_animal_cap() from public;
revoke all on function public.enforce_animal_cap() from anon;
revoke all on function public.enforce_animal_cap() from authenticated;

revoke all on function public.create_invite(uuid) from public;
revoke all on function public.accept_invite(text, text) from public;
revoke all on function public.remove_member(uuid) from public;
revoke all on function public.create_sitter_link(uuid, text, int, timestamptz) from public;
revoke all on function public.revoke_sitter_link(uuid) from public;
revoke all on function public.sitter_open(text) from public;
revoke all on function public.sitter_complete(text, jsonb) from public;
revoke all on function public.sitter_photo_ticket(text) from public;

grant execute on function public.create_invite(uuid) to authenticated;
grant execute on function public.accept_invite(text, text) to authenticated;
grant execute on function public.remove_member(uuid) to authenticated;
grant execute on function public.create_sitter_link(uuid, text, int, timestamptz) to authenticated;
grant execute on function public.revoke_sitter_link(uuid) to authenticated;
grant execute on function public.sitter_open(text) to anon, authenticated;
grant execute on function public.sitter_complete(text, jsonb) to anon, authenticated;
grant execute on function public.sitter_photo_ticket(text) to anon, authenticated;

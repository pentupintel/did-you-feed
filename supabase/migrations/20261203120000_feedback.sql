-- Did You Feed? Notes from barn members. Paste this whole file into the SQL editor and run it once.
-- Safe to run again. Members can add a note and read their own. They cannot change or delete one.
-- The dashboard reads the table as the project owner.

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null default auth.uid() references auth.users (id),
  barn_id uuid references public.barns (id),
  kind text not null check (kind in ('issue', 'positive', 'change')),
  message text not null check (char_length(message) between 1 and 2000),
  page text,
  app_version text,
  user_agent text,
  status text not null default 'new'
);

alter table public.feedback enable row level security;

drop policy if exists feedback_insert on public.feedback;
create policy feedback_insert on public.feedback
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and (barn_id is null or public.is_member(barn_id))
  );

drop policy if exists feedback_select on public.feedback;
create policy feedback_select on public.feedback
  for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.feedback from anon;
revoke all on table public.feedback from public;
revoke update, delete on table public.feedback from authenticated;
grant select, insert on table public.feedback to authenticated;

select
  to_regclass('public.feedback') is not null as table_exists,
  c.relrowsecurity as rls_enabled,
  (
    select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'feedback'
  ) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'feedback';

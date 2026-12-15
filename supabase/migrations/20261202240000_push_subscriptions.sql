-- Phone notice subscriptions. Paste once into the SQL editor.
-- Safe to run again. This file has no secrets.
-- The browser keys are p256dh and auth. device_label is "iPhone", "Mac", and so on.
-- Each person can read and change only their own rows.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  barn_id uuid not null references public.barns (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device_label text not null default '',
  created_at timestamptz not null default now()
);

alter table public.push_subscriptions
  add column if not exists device_label text not null default '';

alter table public.push_subscriptions enable row level security;

drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_member(barn_id));

grant select, insert, update, delete on table public.push_subscriptions to authenticated;

create index if not exists push_subscriptions_barn on public.push_subscriptions (barn_id, user_id);

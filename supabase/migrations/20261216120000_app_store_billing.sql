-- App Store billing through RevenueCat. Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again. Does not change Stripe rows. Members can still only read their barn's billing.
-- Only the service role writes. This file is not applied by the app build.

alter table public.barn_billing
  add column if not exists billing_source text not null default 'stripe';

alter table public.barn_billing
  add column if not exists store_product_id text;

alter table public.barn_billing
  add column if not exists store_transaction_id text;

alter table public.barn_billing drop constraint if exists barn_billing_source_check;
alter table public.barn_billing
  add constraint barn_billing_source_check
  check (billing_source in ('stripe', 'app_store', 'play_store'));

comment on column public.barn_billing.billing_source is
  'stripe for the website, app_store for Apple, play_store for Google. Existing rows stay stripe.';

create table if not exists public.revenuecat_events (
  event_id text primary key,
  barn_id uuid,
  event_type text not null,
  store text not null,
  received_at timestamptz not null default now()
);

alter table public.revenuecat_events enable row level security;

revoke all on table public.revenuecat_events from public;
revoke all on table public.revenuecat_events from anon;
revoke all on table public.revenuecat_events from authenticated;
grant select, insert, update, delete on table public.revenuecat_events to service_role;

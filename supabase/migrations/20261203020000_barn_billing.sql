-- Did You Feed? Barn billing.
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again. Members can read their own barn's row.
-- Only the service role writes. Authenticated users cannot insert, update, or delete.

create table if not exists public.barn_billing (
  barn_id uuid primary key references public.barns (id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text,
  status text check (
    status is null
    or status in ('trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete')
  ),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists barn_billing_customer_idx on public.barn_billing (stripe_customer_id);
create index if not exists barn_billing_subscription_idx on public.barn_billing (stripe_subscription_id);

alter table public.barn_billing enable row level security;

drop policy if exists barn_billing_select on public.barn_billing;
create policy barn_billing_select on public.barn_billing
  for select to authenticated
  using (public.is_member(barn_id));

revoke all on table public.barn_billing from public;
revoke all on table public.barn_billing from anon;
revoke all on table public.barn_billing from authenticated;
grant select on table public.barn_billing to authenticated;
revoke insert, update, delete on table public.barn_billing from authenticated;
revoke delete on table public.barn_billing from authenticated;

grant select, insert, update, delete on table public.barn_billing to service_role;

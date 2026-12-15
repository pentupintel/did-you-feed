-- Daily low-feed nudge clock, and a bird count on a chicken flock.
-- Paste once. Safe to run again. Does not delete chores or animals.
-- Existing row security on tasks and animals stays as it is.

alter table public.tasks add column if not exists last_nudged_at timestamptz;

alter table public.animals add column if not exists flock_count integer;

alter table public.tasks enable row level security;
alter table public.animals enable row level security;

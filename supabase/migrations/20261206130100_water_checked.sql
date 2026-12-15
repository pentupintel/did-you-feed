-- Optional "Water checked" on a feeding check-off, and the owner's switch to ask for it.
-- Not applied from the app. Paste into the SQL editor. Safe to run again.
-- Barn updates already require public.is_owner. This file does not change policies.

alter table public.completions
  add column if not exists water_checked boolean default false;

alter table public.barns
  add column if not exists ask_water_checked boolean default true;

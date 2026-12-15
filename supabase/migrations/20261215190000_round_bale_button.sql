-- Build 129: the Need round bale button on Today, switched per barn by the owner or a co-owner.
-- NOT APPLIED. Apply only after Caroline approves. Safe to run again.
--
-- What it does
--   1. Adds barns.round_bale_button, boolean, NOT NULL, default FALSE. Every existing barn and every new barn is OFF.
--      No existing row is changed by this file. Turning it on for the Home barn is a separate one-line update (below).
--   2. Adds barns.round_bale_fields, jsonb, NOT NULL, default '[]': the owner's own fields for the Need round bale
--      sheet. A JSON array of up to 4 objects: {"label":"How many"} is a typed field, and
--      {"label":"Which field?","choices":["Front field","Back field"]} is a pick list (2 to 8 choices).
--      Empty means no sheet. A check keeps it an array of at most 4 items. The app trims names and choices
--      to 30 characters and reads anything it does not understand as no field.
--   3. Lets a co-owner flip the switch. The primary owner can already update their own barn row (barns_update).
--      guard_barn_co_owner() is replaced with the same rules as build 123 (care_layout), plus two more columns a
--      co-owner may change: round_bale_button and round_bale_fields. Everything else a co-owner is blocked from stays blocked.
--
-- What it does NOT do: no new table, no policy change, no change to low_feed_reports, tasks or push data.
-- The answers need no new column. They are stored with the alert: in the low_feed_reports row's picks, as
-- {"kind":"round_bale","label":"Need round bale","answers":[{"label":"Which pasture","value":"North"}]}, and as one line
-- in the chore's notes so every phone's Today and bell can show them. Each answer keeps its own label, so renaming
-- a field later never changes an old alert.
--
-- Order at release: this migration, then deploy the low-feed and dispatch-alerts edge functions, then the app.
-- The app works without the column: it reads the missing column as OFF and hides the button.
--
-- Turn it on for the Home barn only, with one pick-list field (run after the migration, with the SQL editor or service role):
--   update public.barns
--   set round_bale_button = true,
--       round_bale_fields = '[{"label":"Which field?","choices":["Front field","Back field"]}]'::jsonb,
--       updated_at = now()
--   where id = '2713bd6c-48fe-489b-a6d4-b728ad527411';  -- Home (owner Allison)
-- Plain button, no fields, if that is wanted instead: the same update with round_bale_fields left out.

alter table public.barns
  add column if not exists round_bale_button boolean not null default false;

alter table public.barns
  add column if not exists round_bale_fields jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'barns_round_bale_fields_ok' and conrelid = 'public.barns'::regclass
  ) then
    alter table public.barns
      add constraint barns_round_bale_fields_ok
      check (jsonb_typeof(round_bale_fields) = 'array' and jsonb_array_length(round_bale_fields) <= 4);
  end if;
end $$;

create or replace function public.guard_barn_co_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner(new.id) then
    return new;
  end if;
  if public.is_co_owner(new.id)
     and (
       new.ask_water_checked is distinct from old.ask_water_checked
       or new.round_bale_button is distinct from old.round_bale_button
       or new.round_bale_fields is distinct from old.round_bale_fields
     )
     and new.name is not distinct from old.name
     and new.owner_id is not distinct from old.owner_id
     and new.plan is not distinct from old.plan
     and new.subscription_status is not distinct from old.subscription_status
     and new.timezone is not distinct from old.timezone
     and new.alerts_enabled_at is not distinct from old.alerts_enabled_at
     and new.deleted_at is not distinct from old.deleted_at
     and new.created_at is not distinct from old.created_at
     and (
       new.updated_at is not distinct from old.updated_at
       or new.updated_at > old.updated_at
     )
  then
    return new;
  end if;
  if public.is_co_owner(new.id) then
    raise exception 'Only the barn owner can change that';
  end if;
  return new;
end;
$$;

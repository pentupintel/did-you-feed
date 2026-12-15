-- Did You Feed? Contacts for each animal: vet, farrier, and dentist.
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again. Every field is optional.
-- Existing animal policies and grants already cover every column on the table,
-- including these. Members can read them. Members can edit them. Nobody gains a delete.

alter table public.animals add column if not exists vet_name text;
alter table public.animals add column if not exists vet_phone text;
alter table public.animals add column if not exists farrier_name text;
alter table public.animals add column if not exists farrier_phone text;
alter table public.animals add column if not exists dentist_name text;
alter table public.animals add column if not exists dentist_phone text;

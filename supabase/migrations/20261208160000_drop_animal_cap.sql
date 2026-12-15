-- Every barn can hold as many animals as it needs.
-- Paste once. Safe to run again. Not run from the app.
-- Drops only the cap trigger and its two functions. No other tables or policies.

drop trigger if exists animals_cap on public.animals;

drop function if exists public.enforce_animal_cap();

drop function if exists public.animal_cap();

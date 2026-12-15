-- Ignore a phone write whose updated_at is older than the row already stored.
-- Not applied from the app. Paste into the SQL editor. Safe to run again.
-- Do not re-run 20261205180000_water_troughs.sql or 20261205234500_invites_never_expire.sql.

create or replace function public.ignore_older_update()
returns trigger
language plpgsql
as $$
begin
  if old.updated_at is not null
     and new.updated_at is not null
     and new.updated_at < old.updated_at then
    return null;
  end if;
  return new;
end;
$$;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'animals',
    'people',
    'tasks',
    'events',
    'completions',
    'chips',
    'task_assignments',
    'feed_lines',
    'animal_feedings'
  ]
  loop
    if to_regclass('public.' || tbl) is null then
      continue;
    end if;
    execute format('drop trigger if exists keep_newer_updated_at on public.%I', tbl);
    execute format(
      'create trigger keep_newer_updated_at before update on public.%I for each row execute function public.ignore_older_update()',
      tbl
    );
  end loop;
end $$;

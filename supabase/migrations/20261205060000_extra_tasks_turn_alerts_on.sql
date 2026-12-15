-- DATA UPDATE. Optional. Do not run this with the schema migrations unless you want it.
-- Extra chores were saved with alerts = false, so they never reminded anyone.
-- New extras already default to alerts on. This turns alerts on for the extras
-- that already exist. It does not delete or hide any row.
-- After it runs, open the app once so this phone pulls the change.

update public.tasks
set alerts = true,
    updated_at = now()
where kind = 'extra'
  and alerts = false
  and deleted_at is null;

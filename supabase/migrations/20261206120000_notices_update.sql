-- Saving a notice the barn already has is an update. There was no UPDATE policy,
-- so that upsert failed the USING check (42501) even for the owner.
-- Not applied from the app. Paste into the SQL editor. Safe to run again.

drop policy if exists notices_update on public.notices;
create policy notices_update on public.notices
  for update to authenticated
  using (public.is_member(barn_id))
  with check (public.is_member(barn_id) and kind in ('done', 'all_done', 'who_fed'));

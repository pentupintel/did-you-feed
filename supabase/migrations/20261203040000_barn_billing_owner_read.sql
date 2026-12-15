-- Did You Feed? Let the barn owner read billing even before a members row exists.
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again. Members can still read their barn. Nobody else can.
-- Authenticated users still cannot insert, update, or delete.

drop policy if exists barn_billing_select on public.barn_billing;
create policy barn_billing_select on public.barn_billing
  for select to authenticated
  using (
    public.is_member(barn_id)
    or exists (
      select 1 from public.barns b
      where b.id = barn_id
        and b.owner_id = auth.uid()
    )
  );

revoke insert, update, delete on table public.barn_billing from authenticated;
revoke delete on table public.barn_billing from authenticated;

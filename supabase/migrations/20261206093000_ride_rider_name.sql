-- A ride can name someone who is not a barn member.
-- Not applied from the app. Paste into the SQL editor. Safe to run again.

alter table public.rides alter column rider_member_id drop not null;
alter table public.rides add column if not exists rider_name text;

alter table public.rides drop constraint if exists rides_rider_present;
alter table public.rides add constraint rides_rider_present check (
  rider_member_id is not null
  or (rider_name is not null and length(btrim(rider_name)) > 0)
);

drop policy if exists rides_insert on public.rides;
create policy rides_insert on public.rides
  for insert to authenticated
  with check (
    public.is_member(barn_id)
    and not public.barn_is_paused(barn_id)
    and created_by = auth.uid()
    and (
      (
        rider_member_id is not null
        and exists (
          select 1 from public.members m
          where m.id = rider_member_id
            and m.barn_id = barn_id
            and m.removed_at is null
        )
      )
      or (
        rider_member_id is null
        and rider_name is not null
        and length(btrim(rider_name)) > 0
      )
    )
  );

-- Helper invites do not expire. Already applied on the live database.
-- Do not paste this again. It is safe if it runs again: create_invite is replaced
-- in place, and unused open invites are set to infinity once more.
-- Same function body as 20261202180000_round2.sql, except a new code stays
-- open until the owner cancels it. Owner cancel stays revoke_invite(p_code text)
-- from 20261202220000_revoke_invite.sql. This file does not add another revoke.

create or replace function public.create_invite(p_barn uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  code text;
begin
  if not public.is_owner(p_barn) then
    raise exception 'Only the owner can invite someone';
  end if;
  code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  insert into public.invites (barn_id, code_hash, expires_at)
  values (p_barn, public.token_hash(code), 'infinity'::timestamptz);
  return code;
end;
$$;

revoke all on function public.create_invite(uuid) from public;
revoke all on function public.create_invite(uuid) from anon;
grant execute on function public.create_invite(uuid) to authenticated;

update public.invites
set expires_at = 'infinity'::timestamptz
where accepted_by is null
  and expires_at > now();

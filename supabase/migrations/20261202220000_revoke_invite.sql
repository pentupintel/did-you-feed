-- Turn off a helper invite from Profile. Paste once into the SQL editor.
-- Safe to run again. The code is checked as a hash. anon cannot call this.

create or replace function public.revoke_invite(p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invites%rowtype;
begin
  select * into inv from public.invites
  where code_hash = public.token_hash(p_code)
    and accepted_by is null
    and expires_at > now();
  if inv.id is null then
    return;
  end if;
  if not public.is_owner(inv.barn_id) then
    raise exception 'Only the owner can turn off an invite';
  end if;
  update public.invites set expires_at = now() where id = inv.id;
end;
$$;

revoke all on function public.revoke_invite(text) from public;
revoke all on function public.revoke_invite(text) from anon;
grant execute on function public.revoke_invite(text) to authenticated;

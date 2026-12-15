-- Opening your own invite must not demote an owner or use up the link.
-- Paste once into the SQL editor. Safe to run again.
-- The single-use claim from 20261202230000_invite_single_use.sql stays:
-- the invite is marked used in the same statement that checks it is still open.
-- Someone who is already in the barn gets the barn id back and the link stays open.

drop function if exists public.accept_invite(text, text);

create function public.accept_invite(p_code text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invites%rowtype;
  existing_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  select * into inv from public.invites
  where code_hash = public.token_hash(p_code)
    and expires_at > now()
    and accepted_by is null;

  if inv.id is null then
    raise exception 'That invite is not active';
  end if;

  select m.id into existing_id from public.members m
  where m.barn_id = inv.barn_id
    and m.user_id = auth.uid()
    and m.removed_at is null;

  if existing_id is not null then
    return jsonb_build_object('barn_id', inv.barn_id, 'status', 'already');
  end if;

  update public.invites
  set accepted_by = auth.uid()
  where id = inv.id
    and expires_at > now()
    and accepted_by is null
  returning * into inv;

  if inv.id is null then
    raise exception 'That invite is not active';
  end if;

  insert into public.members (barn_id, user_id, name, role)
  values (inv.barn_id, auth.uid(), coalesce(nullif(trim(p_name), ''), 'Helper'), 'helper')
  on conflict (barn_id, user_id) do update
    set removed_at = null,
        name = excluded.name,
        role = case when public.members.role = 'owner' then public.members.role else 'helper' end;

  return jsonb_build_object('barn_id', inv.barn_id, 'status', 'joined');
end;
$$;

revoke all on function public.accept_invite(text, text) from public;
revoke all on function public.accept_invite(text, text) from anon;
grant execute on function public.accept_invite(text, text) to authenticated;

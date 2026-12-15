-- Public invite preview. Paste once into the SQL editor. Safe to run again.
-- A signed-out visitor with a join link can see the barn name and the owner's
-- first name. The function returns nothing else, and nothing at all for a
-- used, expired, or unknown code. It does not list invites.

create or replace function public.lookup_invite(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invites%rowtype;
  barn_name text;
  inviter text;
begin
  if p_code is null or length(trim(p_code)) < 4 or length(trim(p_code)) > 64 then
    return null;
  end if;

  select * into inv from public.invites
  where code_hash = public.token_hash(trim(p_code))
    and expires_at > now()
    and accepted_by is null;

  if inv.id is null then
    return null;
  end if;

  select b.name into barn_name from public.barns b where b.id = inv.barn_id;
  if barn_name is null or btrim(barn_name) = '' then
    return null;
  end if;

  select split_part(btrim(m.name), ' ', 1) into inviter
  from public.members m
  where m.barn_id = inv.barn_id
    and m.role = 'owner'
    and m.removed_at is null
    and btrim(m.name) <> ''
  order by m.created_at
  limit 1;

  return jsonb_build_object(
    'barn_name', barn_name,
    'inviter_name', nullif(inviter, '')
  );
end;
$$;

revoke all on function public.lookup_invite(text) from public;
revoke all on function public.lookup_invite(text) from anon;
revoke all on function public.lookup_invite(text) from authenticated;
grant execute on function public.lookup_invite(text) to anon, authenticated;

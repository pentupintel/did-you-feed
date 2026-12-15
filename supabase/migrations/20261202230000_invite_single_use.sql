-- Single-use helper invites. Paste once into the SQL editor.
-- Safe to run again. Claiming an invite and marking it used happen in one step,
-- so two people cannot join with the same code. Unused codes still expire after 7 days.

create or replace function public.accept_invite(p_code text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invites%rowtype;
  member_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  update public.invites
  set accepted_by = auth.uid()
  where code_hash = public.token_hash(p_code)
    and expires_at > now()
    and accepted_by is null
  returning * into inv;

  if inv.id is null then
    raise exception 'That invite is not active';
  end if;

  insert into public.members (barn_id, user_id, name, role)
  values (inv.barn_id, auth.uid(), coalesce(nullif(trim(p_name), ''), 'Helper'), 'helper')
  on conflict (barn_id, user_id) do update
    set removed_at = null, name = excluded.name, role = 'helper'
  returning id into member_id;

  return inv.barn_id;
end;
$$;

revoke all on function public.accept_invite(text, text) from public;
revoke all on function public.accept_invite(text, text) from anon;
grant execute on function public.accept_invite(text, text) to authenticated;

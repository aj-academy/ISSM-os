-- ISSM College OS
-- Phase 8C.1 — Auth audit reliability
-- Does not modify Phase 2–8C migration files.
-- Does not weaken audit_logs RLS. Authenticated clients still cannot INSERT.

-- Session-scoped AUTH_LOGIN / AUTH_LOGOUT recording. Table owner insert via
-- SECURITY DEFINER, so login/logout do not depend on the privileged REST key.
create or replace function public.record_auth_audit(p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user public.users%rowtype;
  v_role text;
begin
  if p_action is distinct from 'AUTH_LOGIN' and p_action is distinct from 'AUTH_LOGOUT' then
    raise exception 'Unsupported audit action' using errcode = '22023';
  end if;

  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  select *
    into v_user
  from public.users
  where id = auth.uid();

  if not found then
    raise exception 'User not provisioned' using errcode = 'P0002';
  end if;

  select r.code
    into v_role
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  where ur.user_id = v_user.id
    and ur.status = 'ACTIVE'
  order by case r.code
    when 'SUPER_ADMIN' then 1
    when 'FACULTY_COORDINATOR' then 2
    when 'FACULTY' then 3
    when 'STUDENT' then 4
    else 5
  end
  limit 1;

  insert into public.audit_logs (
    institution_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id
  ) values (
    v_user.institution_id,
    v_user.id,
    v_role,
    p_action,
    'users',
    v_user.id
  );
end;
$$;

revoke all on function public.record_auth_audit(text) from public, anon;
grant execute on function public.record_auth_audit(text) to authenticated;

comment on function public.record_auth_audit(text) is
  'SECURITY DEFINER. Records AUTH_LOGIN or AUTH_LOGOUT for auth.uid() only. Does not accept other actions or actor ids.';

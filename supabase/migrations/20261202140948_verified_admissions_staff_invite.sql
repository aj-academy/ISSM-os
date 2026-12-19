-- Assign campus and Admissions staff membership together with an explicit,
-- attributable identity attestation by a verified Global Super Admin.
create or replace function public.assign_verified_admissions_staff_membership(
  p_user_id uuid,
  p_role_code text,
  p_campus_id uuid,
  p_verified_email text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_institution_id uuid := public.current_app_user_institution_id();
  v_data_class text;
begin
  if v_actor is null
     or p_user_id is not distinct from v_actor
     or not coalesce(public.current_app_user_is_active(), false)
     or not coalesce(public.is_global_super_admin(), false)
     or public.current_app_user_data_class() is distinct from 'REAL' then
    raise exception 'ADMISSIONS_IDENTITY_VERIFICATION_FORBIDDEN' using errcode = '42501';
  end if;

  if p_role_code is null or p_role_code not in (
    'ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR', 'APPLICATION_REVIEWER', 'PANEL_MEMBER'
  ) then
    raise exception 'ADMISSIONS_VALIDATION' using errcode = '22023';
  end if;

  select u.data_class into v_data_class
  from public.users u
  where u.id = p_user_id and u.institution_id = v_institution_id and u.status = 'ACTIVE'
    and lower(btrim(u.email)) = lower(btrim(p_verified_email))
    and exists (
      select 1 from auth.users a
      where a.id = u.id and lower(btrim(a.email)) = lower(btrim(p_verified_email))
    )
  for update of u;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_data_class not in ('UNKNOWN', 'REAL') or v_data_class is null then
    raise exception 'ADMISSIONS_IDENTITY_VERIFICATION_INELIGIBLE' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.user_campus_access ca
    where ca.user_id = p_user_id and ca.status = 'ACTIVE'
      and ca.campus_id is distinct from p_campus_id
  ) then
    raise exception 'ADMISSIONS_VERIFIED_INVITE_CAMPUS_CONFLICT' using errcode = '42501';
  end if;

  if v_data_class = 'UNKNOWN' then
    perform public.classify_user_data_class(
      p_user_id, 'REAL', 'ADMIN_VERIFIED',
      'Global Super Admin verified this institutional staff identity during Admissions onboarding.'
    );
  end if;

  perform public.grant_user_campus_access(
    p_user_id, p_campus_id, 'Inherited from the creating administrator', 'ADMISSIONS'
  );
  return public.assign_admissions_staff_membership(p_user_id, p_role_code);
end;
$$;

revoke all on function public.assign_verified_admissions_staff_membership(uuid, text, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.assign_verified_admissions_staff_membership(uuid, text, uuid, text)
  to authenticated;

-- Users directory page function.
-- Version 20261112190000. 20261112160000 belongs to the timetable draft batch
-- on the scheduling branch, so this unapplied function must not reuse it.
-- Latest migration on main at preparation time: 20261111160000.
-- Prepared locally. Do not apply to QA or Production until a schema-first release.
-- The application keeps the PostgREST inclusion-exclusion fallback until this
-- function is deployed (missing function: PGRST202 / 42883).

create or replace function public.users_directory_sort_key(p_value text)
returns text
language plpgsql
immutable
parallel safe
set search_path = pg_catalog, public
as $$
declare
  v_text text := lower(coalesce(p_value, ''));
  v_result text := '';
  v_match text[];
begin
  while v_text ~ '\d' loop
    v_match := regexp_match(v_text, '^(.*?)(\d+)(.*)$');
    exit when v_match is null;
    v_result := v_result || v_match[1] || lpad(v_match[2], 12, '0');
    v_text := coalesce(v_match[3], '');
  end loop;
  return v_result || v_text;
end;
$$;

revoke all on function public.users_directory_sort_key(text) from public, anon;
grant execute on function public.users_directory_sort_key(text) to authenticated;

create or replace function public.page_operational_users_directory(
  p_status text,
  p_search text,
  p_campus_ids uuid[],
  p_module text,
  p_role text,
  p_sort_column text,
  p_sort_ascending boolean,
  p_limit integer,
  p_offset integer
)
returns table (
  id uuid,
  email text,
  full_name text,
  phone text,
  status text,
  institution_id uuid,
  created_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_institution uuid;
  v_limit integer := least(100, greatest(coalesce(p_limit, 25), 1));
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_ascending boolean := coalesce(p_sort_ascending, true);
  v_column text := case lower(btrim(coalesce(p_sort_column, '')))
    when 'email' then 'email'
    when 'status' then 'status'
    else 'full_name'
  end;
  v_status text := upper(btrim(coalesce(p_status, 'ALL')));
  v_module text := upper(btrim(coalesce(p_module, 'ALL')));
  v_role text := btrim(coalesce(p_role, ''));
  v_search text := left(btrim(coalesce(p_search, '')), 80);
begin
  if auth.uid() is null or not public.is_global_super_admin() then
    raise exception 'USERS_DIRECTORY_FORBIDDEN' using errcode = '42501';
  end if;

  v_institution := public.current_app_user_institution_id();
  if v_institution is null then
    raise exception 'USERS_DIRECTORY_FORBIDDEN' using errcode = '42501';
  end if;

  if v_status = '' then
    v_status := 'ALL';
  end if;
  if v_module = '' then
    v_module := 'ALL';
  end if;
  if upper(v_role) = 'ALL' then
    v_role := '';
  end if;

  v_search := replace(v_search, '\', '\\');
  v_search := replace(v_search, '%', '\%');
  v_search := replace(v_search, '_', '\_');

  if v_status not in ('ALL', 'ACTIVE', 'INACTIVE', 'SUSPENDED')
    or (v_module <> 'ALL' and v_module not in ('ACADEMICS', 'ADMISSIONS', 'PLACEMENTS'))
  then
    return query
    select
      null::uuid,
      null::text,
      null::text,
      null::text,
      null::text,
      null::uuid,
      null::timestamptz,
      0::bigint;
    return;
  end if;

  return query
  with filtered as materialized (
    select
      u.id,
      u.email,
      u.full_name,
      u.phone,
      u.status,
      u.institution_id,
      u.created_at,
      public.users_directory_sort_key(
        case v_column
          when 'email' then u.email
          when 'status' then u.status
          else u.full_name
        end
      ) as sort_key
    from public.users u
    where u.institution_id = v_institution
      and (v_status = 'ALL' or u.status = v_status)
      and (
        v_search = ''
        or u.full_name ilike '%' || v_search || '%' escape '\'
        or u.email ilike '%' || v_search || '%' escape '\'
        or coalesce(u.phone, '') ilike '%' || v_search || '%' escape '\'
        or u.status ilike '%' || v_search || '%' escape '\'
      )
      and (
        p_campus_ids is null
        or cardinality(p_campus_ids) = 0
        or not exists (
          select 1
          from unnest(p_campus_ids) as wanted(campus_id)
          where not (
            exists (
              select 1
              from public.user_campus_access access_row
              where access_row.user_id = u.id
                and access_row.institution_id = v_institution
                and access_row.status = 'ACTIVE'
                and access_row.campus_id = wanted.campus_id
            )
            or exists (
              select 1
              from public.student_profiles student_row
              where student_row.user_id = u.id
                and student_row.institution_id = v_institution
                and student_row.current_campus_id = wanted.campus_id
            )
          )
        )
      )
      and (
        v_module = 'ALL'
        or exists (
          select 1
          from public.user_module_access module_row
          where module_row.user_id = u.id
            and module_row.institution_id = v_institution
            and module_row.status = 'ACTIVE'
            and module_row.module = v_module
        )
      )
      and (
        v_role = ''
        or exists (
          select 1
          from public.user_roles user_role
          join public.roles role_row on role_row.id = user_role.role_id
          where user_role.user_id = u.id
            and user_role.status = 'ACTIVE'
            and role_row.code = v_role
        )
        or exists (
          select 1
          from public.admissions_staff_memberships membership
          where membership.user_id = u.id
            and membership.institution_id = v_institution
            and membership.status = 'ACTIVE'
            and membership.role_code = v_role
        )
        or exists (
          select 1
          from public.user_module_roles module_role
          join public.roles role_row on role_row.id = module_role.role_id
          where module_role.user_id = u.id
            and module_role.institution_id = v_institution
            and module_role.status = 'ACTIVE'
            and role_row.code = v_role
        )
      )
  ),
  totals as (
    select count(*)::bigint as total_count
    from filtered
  )
  select
    page.id,
    page.email,
    page.full_name,
    page.phone,
    page.status,
    page.institution_id,
    page.created_at,
    totals.total_count
  from totals
  left join lateral (
    select
      filtered.id,
      filtered.email,
      filtered.full_name,
      filtered.phone,
      filtered.status,
      filtered.institution_id,
      filtered.created_at
    from filtered
    order by
      case when v_ascending then filtered.sort_key end asc,
      case when not v_ascending then filtered.sort_key end desc,
      filtered.id asc
    limit v_limit
    offset v_offset
  ) page on true;
end;
$$;

revoke all on function public.page_operational_users_directory(text, text, uuid[], text, text, text, boolean, integer, integer)
  from public, anon;
grant execute on function public.page_operational_users_directory(text, text, uuid[], text, text, text, boolean, integer, integer)
  to authenticated;

comment on function public.page_operational_users_directory(text, text, uuid[], text, text, text, boolean, integer, integer) is
  'Global Super Admin users directory page. Institution comes from the session. One filtered scan, exact count, and a bounded page.';

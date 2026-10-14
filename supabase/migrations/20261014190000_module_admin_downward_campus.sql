-- Workstream A: Module Admin assignments reach Faculty Coordinator, Faculty,
-- and the same downward campus pattern for Admissions and Placements.
-- Version is 20261014190000 so it does not collide with
-- 20261014180000_academics_admin_campus_scoped_read.sql.
-- Not executed by this change.
--
-- Campus is operational access. Awarding university is untouched.
-- Global Super Admin stays institution-wide in RLS and has no user_campus_access
-- row. Server services pass the selected campus into the faculty RPCs.
-- A normal module admin uses their single ACTIVE user_campus_access row.

-- ---------------------------------------------------------------------------
-- Academics Module Admin must read the cohorts on their own campus.
-- 20261013120000 recreated these policies with is_super_admin(), which is
-- Global Super Admin only. is_academic_admin() includes that role and the
-- Academics Module Admin. operational_row_campus_visible still hides every
-- other campus, and NULL campus rows, from campus staff.
-- ---------------------------------------------------------------------------
drop policy if exists batches_select_admin_or_coordinator on public.batches;
create policy batches_select_admin_or_coordinator
on public.batches for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_academic_admin() or public.is_faculty_coordinator())
  and public.operational_row_campus_visible(campus_id)
);

drop policy if exists sections_select_admin_or_coordinator on public.sections;
create policy sections_select_admin_or_coordinator
on public.sections for select to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_academic_admin() or public.is_faculty_coordinator())
  and public.operational_row_campus_visible(campus_id)
);

-- Module admins can see users, roles, and campus rows only for their campus.
drop policy if exists users_select_module_admin_same_campus on public.users;
create policy users_select_module_admin_same_campus
on public.users
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.current_app_user_campus_id() is not null
  and not public.is_global_super_admin()
  and (
    public.is_academic_admin()
    or public.is_admissions_module_admin()
    or public.is_placements_admin()
  )
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = users.id
      and access_row.status = 'ACTIVE'
      and access_row.institution_id = users.institution_id
      and access_row.campus_id = public.current_app_user_campus_id()
  )
);

drop policy if exists user_roles_select_module_admin_same_campus on public.user_roles;
create policy user_roles_select_module_admin_same_campus
on public.user_roles
for select
to authenticated
using (
  public.current_app_user_is_active()
  and public.current_app_user_campus_id() is not null
  and not public.is_global_super_admin()
  and (
    public.is_academic_admin()
    or public.is_admissions_module_admin()
    or public.is_placements_admin()
  )
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = user_roles.user_id
      and access_row.status = 'ACTIVE'
      and access_row.campus_id = public.current_app_user_campus_id()
  )
);

drop policy if exists user_campus_access_select_module_admin_campus on public.user_campus_access;
create policy user_campus_access_select_module_admin_campus
on public.user_campus_access
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and campus_id is not null
  and campus_id = public.current_app_user_campus_id()
  and not public.is_global_super_admin()
  and (
    public.is_academic_admin()
    or public.is_admissions_module_admin()
    or public.is_placements_admin()
  )
);

-- Coordinator scope writes were Global Super Admin only after phase 8F.
-- Academics Module Admin may write a scope only when the coordinator and the
-- cohort are on that admin's single campus. Programme-only scopes (null batch)
-- stay invisible here because they are not campus-scoped.
drop policy if exists user_role_scopes_academic_admin_campus on public.user_role_scopes;
create policy user_role_scopes_academic_admin_campus
on public.user_role_scopes
for all
to authenticated
using (
  public.is_academic_admin()
  and not public.is_global_super_admin()
  and public.current_app_user_campus_id() is not null
  and exists (
    select 1
    from public.user_roles user_role
    join public.user_campus_access access_row
      on access_row.user_id = user_role.user_id
     and access_row.status = 'ACTIVE'
     and access_row.campus_id = public.current_app_user_campus_id()
    where user_role.id = user_role_scopes.user_role_id
  )
  and exists (
    select 1
    from public.batches batch
    where batch.id = user_role_scopes.batch_id
      and batch.campus_id = public.current_app_user_campus_id()
  )
  and (
    user_role_scopes.section_id is null
    or exists (
      select 1
      from public.sections section
      where section.id = user_role_scopes.section_id
        and section.campus_id = public.current_app_user_campus_id()
    )
  )
)
with check (
  public.is_academic_admin()
  and not public.is_global_super_admin()
  and public.current_app_user_campus_id() is not null
  and exists (
    select 1
    from public.user_roles user_role
    join public.user_campus_access access_row
      on access_row.user_id = user_role.user_id
     and access_row.status = 'ACTIVE'
     and access_row.campus_id = public.current_app_user_campus_id()
    where user_role.id = user_role_scopes.user_role_id
  )
  and exists (
    select 1
    from public.batches batch
    where batch.id = user_role_scopes.batch_id
      and batch.campus_id = public.current_app_user_campus_id()
  )
  and (
    user_role_scopes.section_id is null
    or exists (
      select 1
      from public.sections section
      where section.id = user_role_scopes.section_id
        and section.campus_id = public.current_app_user_campus_id()
    )
  )
);

-- ---------------------------------------------------------------------------
-- Faculty mapping directory. Zero-argument entry stays for existing callers.
-- Campus staff see faculty on their campus. A caller with no campus row sees
-- only faculty who also have no campus row. Global Super Admin gets no rows
-- from the zero-argument function; the app passes p_campus_id.
-- ---------------------------------------------------------------------------
create or replace function public.list_faculty_mapping_options()
returns table (
  faculty_profile_id uuid,
  employee_id text,
  full_name text,
  department text,
  designation text,
  status text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    fp.id,
    fp.employee_id,
    fp.full_name,
    fp.department,
    fp.designation,
    fp.status
  from public.faculty_profiles fp
  where fp.institution_id = public.current_app_user_institution_id()
    and fp.status = 'ACTIVE'
    and public.current_app_user_is_active()
    and (
      public.is_academic_admin()
      or public.is_faculty_coordinator()
    )
    and (
      case
        when public.is_global_super_admin() then false
        when public.current_app_user_campus_id() is null then
          not exists (
            select 1
            from public.user_campus_access access_row
            where access_row.user_id = fp.user_id
              and access_row.status = 'ACTIVE'
          )
        else exists (
          select 1
          from public.user_campus_access access_row
          where access_row.user_id = fp.user_id
            and access_row.status = 'ACTIVE'
            and access_row.campus_id = public.current_app_user_campus_id()
            and access_row.institution_id = fp.institution_id
        )
      end
    )
  order by fp.full_name
  limit 400;
$$;

revoke all on function public.list_faculty_mapping_options() from public, anon;
grant execute on function public.list_faculty_mapping_options() to authenticated;

create or replace function public.list_faculty_mapping_options(p_campus_id uuid)
returns table (
  faculty_profile_id uuid,
  employee_id text,
  full_name text,
  department text,
  designation text,
  status text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    fp.id,
    fp.employee_id,
    fp.full_name,
    fp.department,
    fp.designation,
    fp.status
  from public.faculty_profiles fp
  where fp.institution_id = public.current_app_user_institution_id()
    and fp.status = 'ACTIVE'
    and public.current_app_user_is_active()
    and (
      public.is_academic_admin()
      or public.is_faculty_coordinator()
    )
    and public.current_app_user_has_campus_access(p_campus_id)
    and exists (
      select 1
      from public.user_campus_access access_row
      where access_row.user_id = fp.user_id
        and access_row.status = 'ACTIVE'
        and access_row.campus_id = p_campus_id
        and access_row.institution_id = fp.institution_id
    )
  order by fp.full_name
  limit 400;
$$;

revoke all on function public.list_faculty_mapping_options(uuid) from public, anon;
grant execute on function public.list_faculty_mapping_options(uuid) to authenticated;

comment on function public.list_faculty_mapping_options(uuid) is
  'SECURITY DEFINER. ACTIVE faculty on one campus for Academic Admin or Faculty Coordinator. Campus must be one the caller can use. No phone, email, or user id.';

create or replace function public.faculty_is_selectable_for_mapping(p_faculty_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_profiles fp
    where fp.id = p_faculty_profile_id
      and fp.institution_id = public.current_app_user_institution_id()
      and fp.status = 'ACTIVE'
      and public.current_app_user_is_active()
      and (
        public.is_academic_admin()
        or public.is_faculty_coordinator()
      )
      and (
        case
          when public.is_global_super_admin() then false
          when public.current_app_user_campus_id() is null then
            not exists (
              select 1
              from public.user_campus_access access_row
              where access_row.user_id = fp.user_id
                and access_row.status = 'ACTIVE'
            )
          else exists (
            select 1
            from public.user_campus_access access_row
            where access_row.user_id = fp.user_id
              and access_row.status = 'ACTIVE'
              and access_row.campus_id = public.current_app_user_campus_id()
              and access_row.institution_id = fp.institution_id
          )
        end
      )
  );
$$;

revoke all on function public.faculty_is_selectable_for_mapping(uuid) from public, anon;
grant execute on function public.faculty_is_selectable_for_mapping(uuid) to authenticated;

create or replace function public.faculty_is_selectable_for_mapping(
  p_faculty_profile_id uuid,
  p_campus_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_profiles fp
    where fp.id = p_faculty_profile_id
      and fp.institution_id = public.current_app_user_institution_id()
      and fp.status = 'ACTIVE'
      and public.current_app_user_is_active()
      and (
        public.is_academic_admin()
        or public.is_faculty_coordinator()
      )
      and public.current_app_user_has_campus_access(p_campus_id)
      and exists (
        select 1
        from public.user_campus_access access_row
        where access_row.user_id = fp.user_id
          and access_row.status = 'ACTIVE'
          and access_row.campus_id = p_campus_id
          and access_row.institution_id = fp.institution_id
      )
  );
$$;

revoke all on function public.faculty_is_selectable_for_mapping(uuid, uuid) from public, anon;
grant execute on function public.faculty_is_selectable_for_mapping(uuid, uuid) to authenticated;

comment on function public.faculty_is_selectable_for_mapping(uuid, uuid) is
  'SECURITY DEFINER. True only for an ACTIVE faculty member whose campus access is the requested campus, and only when the caller may use that campus.';

-- Faculty directory rows follow the faculty member's campus grant.
-- Global Super Admin keeps the existing institution-wide super-admin policy.
-- A non-GSA Academics module admin sees and writes only faculty on their campus.
drop policy if exists faculty_profiles_select_academic_admin_campus on public.faculty_profiles;
create policy faculty_profiles_select_academic_admin_campus
on public.faculty_profiles
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and not public.is_global_super_admin()
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = faculty_profiles.user_id
      and access_row.status = 'ACTIVE'
      and access_row.campus_id = public.current_app_user_campus_id()
      and access_row.institution_id = faculty_profiles.institution_id
  )
);

drop policy if exists faculty_profiles_write_academic_admin_campus on public.faculty_profiles;
create policy faculty_profiles_write_academic_admin_campus
on public.faculty_profiles
for all
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and not public.is_global_super_admin()
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = faculty_profiles.user_id
      and access_row.status = 'ACTIVE'
      and access_row.campus_id = public.current_app_user_campus_id()
      and access_row.institution_id = faculty_profiles.institution_id
  )
)
with check (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and not public.is_global_super_admin()
  and exists (
    select 1
    from public.user_campus_access access_row
    where access_row.user_id = faculty_profiles.user_id
      and access_row.status = 'ACTIVE'
      and access_row.campus_id = public.current_app_user_campus_id()
      and access_row.institution_id = faculty_profiles.institution_id
  )
);

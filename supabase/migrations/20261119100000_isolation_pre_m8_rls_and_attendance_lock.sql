-- Forward-only Pre-Migration-8 isolation fixes & attendance backfill lock guard.
-- Does NOT reference operational scope_id columns (safe before 20261116220000).
--
-- Covers:
--   1. audit_logs_select_super_admin: enforce active status, caller institution_id,
--      and REAL/TEST data_class visibility at the PostgreSQL RLS layer.
--   2. academic_attendance_entries_enforce_lock: permit trusted server-side
--      initial scope_id backfill (NULL -> NOT NULL when no attendance column changes)
--      while preserving ATTENANCE_SESSION_LOCKED for all authenticated/column edits.
--   3. Identity-table SECURITY DEFINER RPCs: list_faculty_mapping_options() (both
--      overloads), list_interview_faculty_candidates(), search_placement_academic_students().
--
-- Do NOT execute against QA or Production without explicit owner approval.

do $$
begin
  if to_regprocedure('public.user_id_data_class_visible(uuid)') is null
     or to_regprocedure('public.identity_data_class_visible(text)') is null
     or to_regprocedure('public.current_app_user_data_class()') is null then
    raise exception '20261119100000 requires data_class visibility helpers from 20261116190000 and 20261118120000';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. audit_logs RLS: enforce institution + REAL/TEST data_class at PostgreSQL layer
-- ---------------------------------------------------------------------------
create or replace function public.audit_log_row_visible(
  p_institution_id uuid,
  p_actor_user_id uuid,
  p_entity_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    public.current_app_user_is_active()
    and public.is_super_admin()
    and p_institution_id = public.current_app_user_institution_id()
    and (
      -- When entity_id references a user row, that user's data_class must be visible.
      p_entity_id is null
      or not exists (select 1 from public.users eu where eu.id = p_entity_id)
      or public.user_id_data_class_visible(p_entity_id)
    )
    and (
      case
        when p_actor_user_id is not null and exists (select 1 from public.users au where au.id = p_actor_user_id) then
          public.user_id_data_class_visible(p_actor_user_id)
        when coalesce(public.current_app_user_data_class(), 'UNKNOWN') = 'TEST' then
          -- Unattributed system logs are hidden from TEST actors unless entity_id is a TEST user.
          p_entity_id is not null
          and exists (select 1 from public.users eu2 where eu2.id = p_entity_id)
          and public.user_id_data_class_visible(p_entity_id)
        else
          true
      end
    );
$$;

alter function public.audit_log_row_visible(uuid, uuid, uuid) owner to postgres;
revoke all on function public.audit_log_row_visible(uuid, uuid, uuid) from public, anon;
grant execute on function public.audit_log_row_visible(uuid, uuid, uuid) to authenticated;

comment on function public.audit_log_row_visible(uuid, uuid, uuid) is
  'Enforces active super-admin status, institution isolation, and actor/target data_class visibility on public.audit_logs.';

drop policy if exists audit_logs_select_super_admin on public.audit_logs;
create policy audit_logs_select_super_admin
on public.audit_logs
for select
to authenticated
using (
  public.audit_log_row_visible(institution_id, actor_user_id, entity_id)
);

-- ---------------------------------------------------------------------------
-- 2. academic_attendance_entries_enforce_lock: permit scope_id-only backfill
--    by trusted server maintenance roles (NULL -> non-NULL), while keeping
--    SUBMITTED/LOCKED attendance rows strictly immutable for authenticated clients
--    and any attendance-field update.
-- ---------------------------------------------------------------------------
create or replace function public.academic_attendance_entries_enforce_lock()
returns trigger
language plpgsql
as $$
declare
  session_status text;
  allow_correction text;
  v_jwt_role text := coalesce(auth.role(), '');
begin
  select s.status into session_status
  from public.academic_attendance_sessions s
  where s.id = new.attendance_session_id;

  if session_status is null then
    raise exception 'ATTENDANCE_SESSION_NOT_FOUND';
  end if;

  if tg_op = 'UPDATE'
     and (
       v_jwt_role = 'service_role'
       or (
         auth.uid() is null
         and v_jwt_role not in ('authenticated', 'anon')
         and session_user in ('postgres', 'supabase_admin')
       )
     )
     and (to_jsonb(new) - 'scope_id') = (to_jsonb(old) - 'scope_id')
     and (to_jsonb(old) ->> 'scope_id') is null
     and (to_jsonb(new) ->> 'scope_id') is not null then
    return new;
  end if;

  if session_status in ('SUBMITTED', 'LOCKED') then
    begin
      allow_correction := current_setting('app.academic_attendance_allow_correction', true);
    exception
      when others then
        allow_correction := '';
    end;
    if allow_correction is distinct from 'on' then
      raise exception 'ATTENDANCE_SESSION_LOCKED'
        using errcode = 'P0001',
          hint = 'Submitted attendance cannot be edited directly. Use a correction request.';
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Pre-Migration-8 SECURITY DEFINER RPCs reading identity/profile tables
-- ---------------------------------------------------------------------------
create or replace function public.list_faculty_mapping_options()
returns table(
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
set search_path to 'public'
as $function$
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
    and public.user_id_data_class_visible(fp.user_id)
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
$function$;

revoke all on function public.list_faculty_mapping_options() from public, anon;
grant execute on function public.list_faculty_mapping_options() to authenticated;

create or replace function public.list_faculty_mapping_options(p_campus_id uuid)
returns table(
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
set search_path to 'public'
as $function$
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
    and public.user_id_data_class_visible(fp.user_id)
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
$function$;

revoke all on function public.list_faculty_mapping_options(uuid) from public, anon;
grant execute on function public.list_faculty_mapping_options(uuid) to authenticated;

create or replace function public.list_interview_faculty_candidates()
returns table(
  faculty_profile_id uuid,
  user_id uuid,
  full_name text,
  department text,
  designation text
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select fp.id, fp.user_id, fp.full_name, fp.department, fp.designation
  from public.faculty_profiles fp
  join public.users u on u.id = fp.user_id
  where public.is_admissions_interview_scheduler()
    and fp.institution_id = public.current_app_user_institution_id()
    and u.institution_id = fp.institution_id
    and fp.status = 'ACTIVE'
    and u.status = 'ACTIVE'
    and fp.user_id is not null
    and public.identity_data_class_visible(u.data_class)
  order by fp.full_name
  limit 200;
$function$;

revoke all on function public.list_interview_faculty_candidates() from public, anon;
grant execute on function public.list_interview_faculty_candidates() to authenticated;

create or replace function public.search_placement_academic_students(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_inst uuid;
  v_q text;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    return '[]'::jsonb;
  end if;

  v_inst := public.current_app_user_institution_id();
  v_q := replace(replace(replace(trim(coalesce(p_query, '')), '\', '\\'), '%', '\%'), '_', '\_');
  if length(v_q) < 2 then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'student_id', row_data.id,
      'register_number', row_data.register_number,
      'full_name', row_data.full_name
    ) order by row_data.full_name)
    from (
      select id, register_number, full_name
      from public.student_profiles
      where institution_id = v_inst
        and status = 'ACTIVE'
        and (
          (user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
          or public.user_id_data_class_visible(user_id)
        )
        and (
          register_number ilike '%' || v_q || '%' escape '\'
          or full_name ilike '%' || v_q || '%' escape '\'
        )
      order by full_name
      limit 20
    ) row_data
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.search_placement_academic_students(text) from public, anon;
grant execute on function public.search_placement_academic_students(text) to authenticated;

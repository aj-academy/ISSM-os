-- Academic Teaching Materials (faculty → assigned students distribution)
-- Additive. Does not alter admissions, placements, attendance, timetable, or document compliance.
-- Extends academic-documents storage accessor with a TEACHING path kind only.
-- Production-ready. Apply only with explicit owner authorization.
--
-- Dependencies (preflight below): operational_scope_visible, timetable_scopes_compatible,
-- academic_enrolment_section_campus_visible, user_id_data_class_visible, storage.objects,
-- academic_documents_storage_can_access (isolation baseline).

do $preflight$
begin
  if to_regprocedure('public.operational_scope_visible(uuid)') is null
     or to_regprocedure('public.current_app_user_institution_id()') is null
     or to_regprocedure('public.current_faculty_profile_id()') is null
     or to_regprocedure('public.user_id_data_class_visible(uuid)') is null
     or to_regprocedure('public.academic_enrolment_section_campus_visible(uuid)') is null
     or to_regprocedure('public.timetable_scopes_compatible(uuid,uuid,uuid)') is null
     or to_regprocedure('public.academic_documents_storage_can_access(text)') is null
     or to_regclass('storage.objects') is null
     or to_regclass('public.faculty_assignments') is null
     or to_regclass('public.notification_events') is null then
    raise exception 'TEACHING_MATERIALS_PREFLIGHT_MISSING_DEPS';
  end if;
end;
$preflight$;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table if not exists public.academic_teaching_materials (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  scope_id uuid references public.data_scopes (id) on delete restrict,
  faculty_profile_id uuid not null references public.faculty_profiles (id) on delete restrict,
  subject_id uuid not null references public.subjects (id) on delete restrict,
  programme_id uuid not null references public.programmes (id) on delete restrict,
  batch_id uuid not null references public.batches (id) on delete restrict,
  semester_id uuid not null references public.semesters (id) on delete restrict,
  title text not null,
  description text,
  category text not null,
  storage_path text not null,
  original_file_name text not null,
  mime_type text not null,
  file_size_bytes bigint not null,
  status text not null default 'DRAFT',
  published_at timestamptz,
  published_by uuid references auth.users (id) on delete set null,
  unpublished_at timestamptz,
  archived_at timestamptz,
  created_by uuid not null references auth.users (id) on delete restrict,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_teaching_materials_title_check check (char_length(btrim(title)) between 1 and 200),
  constraint academic_teaching_materials_description_check check (
    description is null or char_length(description) <= 5000
  ),
  constraint academic_teaching_materials_category_check check (category in (
    'LECTURE_NOTES',
    'ASSIGNMENT',
    'READING',
    'SLIDES',
    'REFERENCE',
    'OTHER'
  )),
  constraint academic_teaching_materials_status_check check (status in (
    'DRAFT',
    'PUBLISHED',
    'UNPUBLISHED',
    'ARCHIVED'
  )),
  constraint academic_teaching_materials_file_size_check check (
    file_size_bytes > 0 and file_size_bytes <= 20971520
  ),
  constraint academic_teaching_materials_storage_path_check check (
    storage_path like (institution_id::text || '/teaching/' || faculty_profile_id::text || '/%')
  ),
  constraint academic_teaching_materials_publish_coherence_check check (
    (status = 'PUBLISHED' and published_at is not null and published_by is not null)
    or (status <> 'PUBLISHED')
  )
);

create index if not exists academic_teaching_materials_inst_created_idx
  on public.academic_teaching_materials (institution_id, created_at desc);

create index if not exists academic_teaching_materials_faculty_status_idx
  on public.academic_teaching_materials (faculty_profile_id, status, created_at desc);

create index if not exists academic_teaching_materials_subject_idx
  on public.academic_teaching_materials (institution_id, subject_id, status);

create index if not exists academic_teaching_materials_scope_idx
  on public.academic_teaching_materials (scope_id);

create unique index if not exists academic_teaching_materials_storage_path_uidx
  on public.academic_teaching_materials (storage_path);

create table if not exists public.academic_teaching_material_targets (
  material_id uuid not null references public.academic_teaching_materials (id) on delete cascade,
  faculty_assignment_id uuid not null references public.faculty_assignments (id) on delete restrict,
  section_id uuid not null references public.sections (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (material_id, section_id)
);

create index if not exists academic_teaching_material_targets_assignment_idx
  on public.academic_teaching_material_targets (faculty_assignment_id);

create index if not exists academic_teaching_material_targets_section_idx
  on public.academic_teaching_material_targets (section_id);

create table if not exists public.academic_teaching_material_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  material_id uuid not null references public.academic_teaching_materials (id) on delete cascade,
  event_type text not null,
  actor_user_id uuid references auth.users (id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint academic_teaching_material_events_type_check check (event_type in (
    'CREATED',
    'UPDATED',
    'PUBLISHED',
    'UNPUBLISHED',
    'ARCHIVED',
    'DOWNLOADED'
  ))
);

create index if not exists academic_teaching_material_events_material_idx
  on public.academic_teaching_material_events (material_id, created_at desc);

comment on table public.academic_teaching_materials is
  'Faculty teaching materials distributed to assigned class sections. Separate from personal academic_documents and document compliance.';

-- ---------------------------------------------------------------------------
-- 2. Operational scope trigger
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regprocedure('public.operational_row_assign_and_guard_scope()') is not null then
    execute 'drop trigger if exists academic_teaching_materials_scope_guard on public.academic_teaching_materials';
    execute $t$
      create trigger academic_teaching_materials_scope_guard
      before insert or update or delete on public.academic_teaching_materials
      for each row execute function public.operational_row_assign_and_guard_scope()
    $t$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------

create or replace function public.academic_teaching_materials_faculty_owns(p_faculty_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_faculty_profile_id is not null
     and p_faculty_profile_id = public.current_faculty_profile_id();
$$;

create or replace function public.academic_teaching_materials_student_can_read(p_material_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.academic_teaching_materials m
    join public.academic_teaching_material_targets t on t.material_id = m.id
    join public.student_academic_enrolments e
      on e.institution_id = m.institution_id
     and e.programme_id = m.programme_id
     and e.batch_id = m.batch_id
     and e.semester_id = m.semester_id
     and e.section_id = t.section_id
     and e.status = 'ACTIVE'
     and e.student_profile_id = public.current_student_profile_id()
     and coalesce(public.operational_scope_visible(e.scope_id), false)
    join public.student_profiles sp
      on sp.id = e.student_profile_id
     and sp.institution_id = m.institution_id
     and public.user_id_data_class_visible(sp.user_id)
    where m.id = p_material_id
      and m.institution_id = public.current_app_user_institution_id()
      and m.status = 'PUBLISHED'
      and coalesce(public.operational_scope_visible(m.scope_id), false)
  );
$$;

create or replace function public.academic_teaching_materials_assert_assignment_targets(
  p_faculty_profile_id uuid,
  p_subject_id uuid,
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_assignment_ids uuid[]
)
returns table (faculty_assignment_id uuid, section_id uuid)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_matched int;
begin
  if p_assignment_ids is null or coalesce(cardinality(p_assignment_ids), 0) = 0 then
    raise exception 'TEACHING_MATERIAL_TARGETS_REQUIRED';
  end if;

  select count(*)::int
    into v_matched
  from public.faculty_assignments a
  where a.id = any (p_assignment_ids)
    and a.faculty_profile_id = p_faculty_profile_id
    and a.institution_id = public.current_app_user_institution_id()
    and a.status = 'ACTIVE'
    and a.subject_id = p_subject_id
    and a.programme_id = p_programme_id
    and a.batch_id = p_batch_id
    and a.semester_id = p_semester_id
    and coalesce(public.operational_scope_visible(a.scope_id), false)
    and public.academic_enrolment_section_campus_visible(a.section_id);

  if v_matched <> cardinality(p_assignment_ids) then
    raise exception 'TEACHING_MATERIAL_ASSIGNMENT_FORBIDDEN';
  end if;

  return query
  select a.id, a.section_id
  from public.faculty_assignments a
  where a.id = any (p_assignment_ids)
    and a.faculty_profile_id = p_faculty_profile_id
    and a.institution_id = public.current_app_user_institution_id()
    and a.status = 'ACTIVE'
    and a.subject_id = p_subject_id
    and a.programme_id = p_programme_id
    and a.batch_id = p_batch_id
    and a.semester_id = p_semester_id
    and coalesce(public.operational_scope_visible(a.scope_id), false)
    and public.academic_enrolment_section_campus_visible(a.section_id);
end;
$$;

revoke all on function public.academic_teaching_materials_faculty_owns(uuid) from public, anon;
grant execute on function public.academic_teaching_materials_faculty_owns(uuid) to authenticated;
revoke all on function public.academic_teaching_materials_student_can_read(uuid) from public, anon;
grant execute on function public.academic_teaching_materials_student_can_read(uuid) to authenticated;
revoke all on function public.academic_teaching_materials_assert_assignment_targets(uuid, uuid, uuid, uuid, uuid, uuid[])
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------------

alter table public.academic_teaching_materials enable row level security;
alter table public.academic_teaching_material_targets enable row level security;
alter table public.academic_teaching_material_events enable row level security;

drop policy if exists academic_teaching_materials_select on public.academic_teaching_materials;
create policy academic_teaching_materials_select
  on public.academic_teaching_materials
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.operational_scope_visible(scope_id)
    and (
      public.is_academic_admin()
      or public.academic_teaching_materials_faculty_owns(faculty_profile_id)
      or (
        status = 'PUBLISHED'
        and public.academic_teaching_materials_student_can_read(id)
      )
    )
  );

-- Mutations via SECURITY DEFINER RPCs only.
drop policy if exists academic_teaching_materials_no_direct_write on public.academic_teaching_materials;
create policy academic_teaching_materials_no_direct_write
  on public.academic_teaching_materials
  for all
  to authenticated
  using (false)
  with check (false);

drop policy if exists academic_teaching_material_targets_select on public.academic_teaching_material_targets;
create policy academic_teaching_material_targets_select
  on public.academic_teaching_material_targets
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.academic_teaching_materials m
      where m.id = material_id
    )
  );

drop policy if exists academic_teaching_material_targets_no_direct_write
  on public.academic_teaching_material_targets;
create policy academic_teaching_material_targets_no_direct_write
  on public.academic_teaching_material_targets
  for all
  to authenticated
  using (false)
  with check (false);

drop policy if exists academic_teaching_material_events_select on public.academic_teaching_material_events;
create policy academic_teaching_material_events_select
  on public.academic_teaching_material_events
  for select
  to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.academic_teaching_materials m
      where m.id = material_id
        and (
          public.is_academic_admin()
          or public.academic_teaching_materials_faculty_owns(m.faculty_profile_id)
        )
    )
  );

drop policy if exists academic_teaching_material_events_no_direct_write
  on public.academic_teaching_material_events;
create policy academic_teaching_material_events_no_direct_write
  on public.academic_teaching_material_events
  for all
  to authenticated
  using (false)
  with check (false);

-- ---------------------------------------------------------------------------
-- 5. Storage path kind + access (extend hardened accessor; keep isolation checks)
-- ---------------------------------------------------------------------------

create or replace function public.academic_documents_storage_path_kind(object_name text)
returns text
language sql
immutable
set search_path = pg_catalog, public
as $$
  select case
    when split_part(object_name, '/', 2) = 'submissions' then 'SUBMISSION'
    when split_part(object_name, '/', 2) in ('STUDENT', 'FACULTY') then 'REPOSITORY'
    when split_part(object_name, '/', 2) = 'teaching' then 'TEACHING'
    else 'UNKNOWN'
  end;
$$;

alter function public.academic_documents_storage_path_kind(text) owner to postgres;
revoke all on function public.academic_documents_storage_path_kind(text) from public, anon;
grant execute on function public.academic_documents_storage_path_kind(text) to authenticated;

create or replace function public.academic_documents_storage_can_access(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_obj_inst uuid := public.safe_uuid_or_null(split_part(object_name, '/', 1));
  v_segment2 text := nullif(split_part(object_name, '/', 2), '');
  v_kind text := case
    when split_part(object_name, '/', 2) = 'submissions' then 'SUBMISSION'
    when split_part(object_name, '/', 2) in ('STUDENT', 'FACULTY') then 'REPOSITORY'
    when split_part(object_name, '/', 2) = 'teaching' then 'TEACHING'
    else 'UNKNOWN'
  end;
  v_owner_type text;
  v_owner_profile_id uuid;
  v_owner_user_id uuid;
  v_req_id uuid;
  v_student_profile_id uuid;
  v_doc_found boolean := false;
  v_doc_scope uuid;
  v_sub_found boolean := false;
  v_sub_scope uuid;
  v_role_ok boolean := false;
  v_review_ok boolean := false;
  v_material_id uuid;
  v_mat_found boolean := false;
  v_mat_scope uuid;
  v_mat_faculty uuid;
  v_mat_status text;
begin
  if auth.uid() is null
     or not public.current_app_user_is_active()
     or v_inst is null
     or v_obj_inst is distinct from v_inst then
    return false;
  end if;

  if v_kind = 'SUBMISSION' then
    v_req_id := public.safe_uuid_or_null(split_part(object_name, '/', 3));
    v_student_profile_id := public.safe_uuid_or_null(split_part(object_name, '/', 4));
    if v_student_profile_id is null then
      return false;
    end if;

    select sp.user_id into v_owner_user_id
    from public.student_profiles sp
    where sp.id = v_student_profile_id
      and sp.institution_id = v_inst;
    if not found then
      return false;
    end if;

    if not (
      v_owner_user_id = auth.uid()
      or (
        (v_owner_user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
        or public.user_id_data_class_visible(v_owner_user_id)
      )
    ) then
      return false;
    end if;

    if to_regclass('public.academic_document_submissions') is not null then
      execute $q$
        select true, s.scope_id
        from public.academic_document_submissions s
        where s.storage_path = $1
          and s.institution_id = $2
        limit 1
      $q$ into v_sub_found, v_sub_scope using object_name, v_inst;

      if coalesce(v_sub_found, false) and not public.operational_scope_visible(v_sub_scope) then
        return false;
      end if;
    end if;

    if public.is_academic_admin()
       or v_student_profile_id = public.current_student_profile_id() then
      return true;
    end if;

    if to_regprocedure('public.academic_compliance_can_review_student(uuid)') is not null then
      execute 'select public.academic_compliance_can_review_student($1)'
        into v_review_ok using v_student_profile_id;
      return coalesce(v_review_ok, false);
    end if;

    return false;
  elsif v_kind = 'REPOSITORY' then
    v_owner_type := v_segment2;
    v_owner_profile_id := public.safe_uuid_or_null(split_part(object_name, '/', 3));
    if v_owner_profile_id is null then
      return false;
    end if;

    if v_owner_type = 'STUDENT' then
      select sp.user_id into v_owner_user_id
      from public.student_profiles sp
      where sp.id = v_owner_profile_id
        and sp.institution_id = v_inst;
    elsif v_owner_type = 'FACULTY' then
      select fp.user_id into v_owner_user_id
      from public.faculty_profiles fp
      where fp.id = v_owner_profile_id
        and fp.institution_id = v_inst;
    else
      return false;
    end if;

    if not found then
      return false;
    end if;

    if not (
      v_owner_user_id = auth.uid()
      or (
        (v_owner_user_id is null and coalesce(public.current_app_user_data_class(), 'UNKNOWN') <> 'TEST')
        or public.user_id_data_class_visible(v_owner_user_id)
      )
    ) then
      return false;
    end if;

    select true, d.scope_id
      into v_doc_found, v_doc_scope
    from public.academic_documents d
    where d.storage_path = object_name
      and d.institution_id = v_inst
    limit 1;

    if coalesce(v_doc_found, false) and not public.operational_scope_visible(v_doc_scope) then
      return false;
    end if;

    if public.is_academic_admin()
       or (v_owner_type = 'STUDENT' and v_owner_profile_id = public.current_student_profile_id())
       or (v_owner_type = 'FACULTY' and v_owner_profile_id = public.current_faculty_profile_id()) then
      return true;
    end if;

    if to_regprocedure('public.academic_documents_coordinator_can_access_owner(text,uuid)') is not null then
      execute 'select public.academic_documents_coordinator_can_access_owner($1, $2)'
        into v_role_ok using v_owner_type, v_owner_profile_id;
      return coalesce(v_role_ok, false);
    end if;

    return public.is_faculty_coordinator();
  elsif v_kind = 'TEACHING' then
    -- SELECT-only semantics for teaching objects (insert/update use dedicated helpers).
    return public.academic_teaching_materials_storage_authorize(object_name, 'SELECT');
  end if;

  return false;
end;
$$;

alter function public.academic_documents_storage_can_access(text) owner to postgres;
revoke all on function public.academic_documents_storage_can_access(text) from public, anon;
grant execute on function public.academic_documents_storage_can_access(text) to authenticated;

-- Operation-separated teaching storage authorization.
-- Path contract: {institution_id}/teaching/{faculty_profile_id}/{material_id}/{file}
create or replace function public.academic_teaching_materials_storage_authorize(
  object_name text,
  p_operation text
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_obj_inst uuid := public.safe_uuid_or_null(split_part(object_name, '/', 1));
  v_faculty_seg uuid := public.safe_uuid_or_null(split_part(object_name, '/', 3));
  v_material_id uuid := public.safe_uuid_or_null(split_part(object_name, '/', 4));
  v_faculty uuid := public.current_faculty_profile_id();
  v_op text := upper(coalesce(p_operation, ''));
  v_mat_found boolean := false;
  v_mat_scope uuid;
  v_mat_faculty uuid;
  v_mat_status text;
  v_mat_path text;
  v_faculty_active boolean := false;
begin
  if auth.uid() is null
     or not public.current_app_user_is_active()
     or v_inst is null
     or v_obj_inst is distinct from v_inst
     or split_part(object_name, '/', 2) <> 'teaching'
     or v_faculty_seg is null
     or v_material_id is null
     or v_op not in ('SELECT', 'INSERT', 'UPDATE') then
    return false;
  end if;

  select true, m.scope_id, m.faculty_profile_id, m.status, m.storage_path
    into v_mat_found, v_mat_scope, v_mat_faculty, v_mat_status, v_mat_path
  from public.academic_teaching_materials m
  where m.id = v_material_id
    and m.institution_id = v_inst
  limit 1;

  if coalesce(v_mat_found, false) then
    if v_mat_path is distinct from object_name then
      return false;
    end if;
    if v_mat_faculty is distinct from v_faculty_seg then
      return false;
    end if;
    if not coalesce(public.operational_scope_visible(v_mat_scope), false) then
      return false;
    end if;

    if v_op = 'SELECT' then
      if public.is_academic_admin()
         or public.academic_teaching_materials_faculty_owns(v_mat_faculty) then
        return true;
      end if;
      return v_mat_status = 'PUBLISHED'
        and public.academic_teaching_materials_student_can_read(v_material_id);
    end if;

    -- INSERT/UPDATE: owner faculty (ACTIVE) or academic admin only; never students.
    if public.current_student_profile_id() is not null
       and not public.academic_teaching_materials_faculty_owns(v_mat_faculty)
       and not public.is_academic_admin() then
      return false;
    end if;
    if not (
      public.is_academic_admin()
      or public.academic_teaching_materials_faculty_owns(v_mat_faculty)
    ) then
      return false;
    end if;
    if v_mat_status not in ('DRAFT', 'UNPUBLISHED') and not public.is_academic_admin() then
      return false;
    end if;
    return true;
  end if;

  -- Unregistered staged object: faculty-owned path prefix only; no student access.
  if v_faculty is null or v_faculty is distinct from v_faculty_seg then
    return false;
  end if;

  select exists (
    select 1
    from public.faculty_profiles fp
    where fp.id = v_faculty
      and fp.institution_id = v_inst
      and fp.status = 'ACTIVE'
  ) into v_faculty_active;
  if not coalesce(v_faculty_active, false) then
    return false;
  end if;

  if v_op = 'SELECT' then
    return true; -- own staged path only (prefix already matched)
  end if;
  if v_op = 'INSERT' then
    return true; -- first-write staging; UPDATE of unregistered objects denied
  end if;
  return false; -- UPDATE unregistered denied (blocks overwrite of another faculty's staged file)
end;
$$;

alter function public.academic_teaching_materials_storage_authorize(text, text) owner to postgres;
revoke all on function public.academic_teaching_materials_storage_authorize(text, text) from public, anon;
grant execute on function public.academic_teaching_materials_storage_authorize(text, text) to authenticated;

create or replace function public.academic_documents_storage_can_insert(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if split_part(object_name, '/', 2) = 'teaching' then
    return public.academic_teaching_materials_storage_authorize(object_name, 'INSERT');
  end if;
  return public.academic_documents_storage_can_access(object_name);
end;
$$;

create or replace function public.academic_documents_storage_can_update(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if split_part(object_name, '/', 2) = 'teaching' then
    return public.academic_teaching_materials_storage_authorize(object_name, 'UPDATE');
  end if;
  return public.academic_documents_storage_can_access(object_name);
end;
$$;

alter function public.academic_documents_storage_can_insert(text) owner to postgres;
alter function public.academic_documents_storage_can_update(text) owner to postgres;
revoke all on function public.academic_documents_storage_can_insert(text) from public, anon;
revoke all on function public.academic_documents_storage_can_update(text) from public, anon;
grant execute on function public.academic_documents_storage_can_insert(text) to authenticated;
grant execute on function public.academic_documents_storage_can_update(text) to authenticated;

drop policy if exists academic_documents_storage_insert on storage.objects;
create policy academic_documents_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_insert(name)
  );

drop policy if exists academic_documents_storage_update on storage.objects;
create policy academic_documents_storage_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_update(name)
  )
  with check (
    bucket_id = 'academic-documents'
    and public.academic_documents_storage_can_update(name)
  );

-- ---------------------------------------------------------------------------
-- 6. Notification event key
-- ---------------------------------------------------------------------------

alter table public.notification_events
  drop constraint if exists notification_events_key_check;

alter table public.notification_events
  add constraint notification_events_key_check check (event_key in (
    'TIMETABLE_CREATED',
    'TIMETABLE_UPDATED',
    'TIMETABLE_CANCELLED',
    'TIMETABLE_RESCHEDULED',
    'ASSESSMENT_CREATED',
    'ASSESSMENT_UPDATED',
    'MARKS_PUBLISHED',
    'DOCUMENT_REQUESTED',
    'DOCUMENT_REJECTED',
    'DOCUMENT_VERIFIED',
    'ANNOUNCEMENT_PUBLISHED',
    'ATTENDANCE_WARNING',
    'TEACHING_MATERIAL_PUBLISHED',
    'NEW_LEAD_RECEIVED',
    'LEAD_ASSIGNED',
    'LEAD_REASSIGNED',
    'FOLLOWUP_DUE',
    'FOLLOWUP_OVERDUE',
    'APPLICATION_SUBMITTED',
    'APPLICATION_STATUS_CHANGED',
    'INTERVIEW_SCHEDULED',
    'INTERVIEW_RESCHEDULED',
    'ASSESSMENT_PENDING',
    'ADMISSION_STATUS_CHANGED',
    'EMAIL_DELIVERY_FAILURE',
    'WHATSAPP_DELIVERY_FAILURE',
    'WEBSITE_INTEGRATION_FAILURE',
    'SYSTEM_WORKFLOW_FAILURE',
    'DUPLICATE_LEAD_DETECTED',
    'IMPORT_LEAD_SUMMARY',
    'LEAD_DELETED'
  ));

-- ---------------------------------------------------------------------------
-- 7. RPCs
-- ---------------------------------------------------------------------------

create or replace function public.register_academic_teaching_material(
  p_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_subject_id uuid,
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_assignment_ids uuid[],
  p_storage_path text,
  p_original_file_name text,
  p_mime_type text,
  p_file_size_bytes bigint,
  p_publish boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_faculty uuid := public.current_faculty_profile_id();
  v_actor uuid := auth.uid();
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_scope uuid;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;
  if v_faculty is null then
    raise exception 'TEACHING_MATERIAL_FACULTY_REQUIRED';
  end if;
  if not exists (
    select 1
    from public.faculty_profiles fp
    where fp.id = v_faculty
      and fp.institution_id = v_inst
      and fp.status = 'ACTIVE'
  ) then
    raise exception 'TEACHING_MATERIAL_FACULTY_REQUIRED';
  end if;
  if p_storage_path not like (
    v_inst::text || '/teaching/' || v_faculty::text || '/' || v_id::text || '/%'
  ) then
    raise exception 'TEACHING_MATERIAL_STORAGE_PATH_INVALID';
  end if;

  select a.scope_id
    into v_scope
  from public.faculty_assignments a
  where a.id = p_assignment_ids[1]
    and a.faculty_profile_id = v_faculty
    and a.institution_id = v_inst
    and a.status = 'ACTIVE'
    and coalesce(public.operational_scope_visible(a.scope_id), false)
  limit 1;

  insert into public.academic_teaching_materials (
    id, institution_id, scope_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id,
    title, description, category, storage_path, original_file_name, mime_type, file_size_bytes,
    status, created_by, updated_by
  ) values (
    v_id, v_inst, v_scope, v_faculty, p_subject_id, p_programme_id, p_batch_id, p_semester_id,
    btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''), p_category,
    p_storage_path, p_original_file_name, p_mime_type, p_file_size_bytes,
    'DRAFT', v_actor, v_actor
  );

  insert into public.academic_teaching_material_targets (material_id, faculty_assignment_id, section_id)
  select v_id, x.faculty_assignment_id, x.section_id
  from public.academic_teaching_materials_assert_assignment_targets(
    v_faculty, p_subject_id, p_programme_id, p_batch_id, p_semester_id, p_assignment_ids
  ) x;

  insert into public.academic_teaching_material_events (
    institution_id, material_id, event_type, actor_user_id, details
  ) values (
    v_inst, v_id, 'CREATED', v_actor,
    jsonb_build_object('status', 'DRAFT', 'assignmentIds', to_jsonb(p_assignment_ids))
  );

  if coalesce(p_publish, false) then
    perform public.publish_academic_teaching_material(v_id);
  end if;

  return v_id;
end;
$$;

create or replace function public.update_academic_teaching_material_draft(
  p_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_assignment_ids uuid[] default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_faculty uuid := public.current_faculty_profile_id();
  v_actor uuid := auth.uid();
  v_row public.academic_teaching_materials%rowtype;
begin
  if v_actor is null or v_faculty is null or v_inst is null then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;

  select * into v_row
  from public.academic_teaching_materials
  where id = p_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'TEACHING_MATERIAL_NOT_FOUND';
  end if;
  if v_row.faculty_profile_id is distinct from v_faculty and not public.is_academic_admin() then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;
  if v_row.status not in ('DRAFT', 'UNPUBLISHED') then
    raise exception 'TEACHING_MATERIAL_NOT_EDITABLE';
  end if;

  update public.academic_teaching_materials
  set title = btrim(p_title),
      description = nullif(btrim(coalesce(p_description, '')), ''),
      category = p_category,
      updated_by = v_actor,
      updated_at = now()
  where id = p_id;

  if p_assignment_ids is not null then
    delete from public.academic_teaching_material_targets where material_id = p_id;
    insert into public.academic_teaching_material_targets (material_id, faculty_assignment_id, section_id)
    select p_id, x.faculty_assignment_id, x.section_id
    from public.academic_teaching_materials_assert_assignment_targets(
      v_row.faculty_profile_id, v_row.subject_id, v_row.programme_id, v_row.batch_id, v_row.semester_id, p_assignment_ids
    ) x;
  end if;

  insert into public.academic_teaching_material_events (
    institution_id, material_id, event_type, actor_user_id, details
  ) values (
    v_inst, p_id, 'UPDATED', v_actor, jsonb_build_object('status', v_row.status)
  );

  return p_id;
end;
$$;

drop function if exists public.publish_academic_teaching_material(uuid, boolean);

create or replace function public.publish_academic_teaching_material(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, storage
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_faculty uuid := public.current_faculty_profile_id();
  v_actor uuid := auth.uid();
  v_row public.academic_teaching_materials%rowtype;
  v_assignment_ids uuid[];
  v_event_id uuid;
  v_dedupe text;
  v_recipient record;
  v_faculty_name text;
  v_actor_class text;
  v_actor_default_scope uuid;
  v_object_found boolean := false;
  v_storage_size bigint;
  v_storage_mime text;
begin
  if v_actor is null or v_inst is null then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;

  select * into v_row
  from public.academic_teaching_materials
  where id = p_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'TEACHING_MATERIAL_NOT_FOUND';
  end if;
  if v_row.faculty_profile_id is distinct from v_faculty and not public.is_academic_admin() then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;
  if v_row.status not in ('DRAFT', 'UNPUBLISHED') then
    raise exception 'TEACHING_MATERIAL_NOT_PUBLISHABLE';
  end if;

  -- Publish-time: ACTIVE faculty still required
  if not exists (
    select 1
    from public.faculty_profiles fp
    where fp.id = v_row.faculty_profile_id
      and fp.institution_id = v_inst
      and fp.status = 'ACTIVE'
  ) then
    raise exception 'TEACHING_MATERIAL_FACULTY_REQUIRED';
  end if;

  -- Material scope must be present + visible (recipient RLS / scope_guard)
  if v_row.scope_id is null
     or not coalesce(public.operational_scope_visible(v_row.scope_id), false) then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;

  -- Compatible with operational_row_assign_and_guard_scope on notification inserts:
  -- REAL actors may only write actor default scope; TEST must write a visible TEST scope.
  -- Do not omit scope_id (trigger would assign actor default, which can diverge from material).
  v_actor_class := coalesce(public.current_app_user_data_class(), 'UNKNOWN');
  v_actor_default_scope := public.current_app_user_default_scope_id();
  if v_actor_class = 'UNKNOWN' then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;
  if v_actor_class = 'REAL'
     and v_row.scope_id is distinct from v_actor_default_scope then
    raise exception 'TEACHING_MATERIAL_SCOPE_INCOMPATIBLE';
  end if;

  select array_agg(distinct t.faculty_assignment_id order by t.faculty_assignment_id)
    into v_assignment_ids
  from public.academic_teaching_material_targets t
  where t.material_id = p_id;

  if v_assignment_ids is null or coalesce(cardinality(v_assignment_ids), 0) = 0 then
    raise exception 'TEACHING_MATERIAL_TARGETS_REQUIRED';
  end if;

  -- Publish-time revalidation of currently authorized ACTIVE assignment targets
  perform 1
  from public.academic_teaching_materials_assert_assignment_targets(
    v_row.faculty_profile_id,
    v_row.subject_id,
    v_row.programme_id,
    v_row.batch_id,
    v_row.semester_id,
    v_assignment_ids
  );

  -- Targets must be currently effective and scope-compatible with the material
  -- (no cross-scope / cross-campus delivery via stale or foreign assignments).
  if exists (
    select 1
    from public.academic_teaching_material_targets t
    join public.faculty_assignments a on a.id = t.faculty_assignment_id
    where t.material_id = p_id
      and (
        a.status is distinct from 'ACTIVE'
        or a.effective_from > (timezone('utc', now()))::date
        or (a.effective_to is not null and a.effective_to < (timezone('utc', now()))::date)
        or not coalesce(
          public.timetable_scopes_compatible(v_inst, v_row.scope_id, a.scope_id),
          a.scope_id is not distinct from v_row.scope_id
        )
        or not coalesce(public.academic_enrolment_section_campus_visible(a.section_id), false)
      )
  ) then
    raise exception 'TEACHING_MATERIAL_ASSIGNMENT_FORBIDDEN';
  end if;

  -- Registered storage object must exist; metadata must match when present
  select
    true,
    nullif(o.metadata->>'size', '')::bigint,
    coalesce(
      nullif(o.metadata->>'mimetype', ''),
      nullif(o.metadata->>'contentType', ''),
      nullif(o.metadata->>'content-type', '')
    )
    into v_object_found, v_storage_size, v_storage_mime
  from storage.objects o
  where o.bucket_id = 'academic-documents'
    and o.name = v_row.storage_path
  limit 1;

  if not coalesce(v_object_found, false) then
    raise exception 'TEACHING_MATERIAL_STORAGE_MISSING';
  end if;
  if v_storage_size is not null
     and v_storage_size is distinct from v_row.file_size_bytes then
    raise exception 'TEACHING_MATERIAL_STORAGE_METADATA_MISMATCH';
  end if;
  if v_storage_mime is not null
     and lower(v_storage_mime) is distinct from lower(v_row.mime_type) then
    raise exception 'TEACHING_MATERIAL_STORAGE_METADATA_MISMATCH';
  end if;

  update public.academic_teaching_materials
  set status = 'PUBLISHED',
      published_at = coalesce(published_at, now()),
      published_by = coalesce(published_by, v_actor),
      unpublished_at = null,
      updated_by = v_actor,
      updated_at = now()
  where id = p_id;

  insert into public.academic_teaching_material_events (
    institution_id, material_id, event_type, actor_user_id, details
  ) values (
    v_inst, p_id, 'PUBLISHED', v_actor, '{}'::jsonb
  );

  select coalesce(nullif(btrim(fp.full_name), ''), 'Faculty')
    into v_faculty_name
  from public.faculty_profiles fp
  where fp.id = v_row.faculty_profile_id;

  v_dedupe := 'teaching-material-published:' || p_id::text;

  if not exists (
    select 1
    from public.notification_events ne
    where ne.institution_id = v_inst
      and ne.dedupe_key = v_dedupe
  ) then
    insert into public.notification_events (
      institution_id, scope_id, event_key, source_entity_type, source_entity_id, actor_user_id,
      title, body_text, cta_path, importance, status, recipient_count, dedupe_key, metadata
    ) values (
      v_inst,
      v_row.scope_id,
      'TEACHING_MATERIAL_PUBLISHED',
      'academic_teaching_materials',
      p_id,
      v_actor,
      'New teaching material available',
      coalesce(v_faculty_name, 'Faculty') || ' published "' || v_row.title || '".',
      '/academics/student/teaching-materials',
      'NORMAL',
      'FANNED_OUT',
      0,
      v_dedupe,
      jsonb_build_object(
        'assignmentIds', to_jsonb(coalesce(v_assignment_ids, array[]::uuid[])),
        'materialScopeId', v_row.scope_id
      )
    )
    returning id into v_event_id;

    for v_recipient in
      select distinct sp.user_id as user_id
      from public.academic_teaching_material_targets t
      join public.academic_teaching_materials m on m.id = t.material_id
      join public.faculty_assignments a
        on a.id = t.faculty_assignment_id
       and a.status = 'ACTIVE'
       and coalesce(
         public.timetable_scopes_compatible(m.institution_id, m.scope_id, a.scope_id),
         a.scope_id is not distinct from m.scope_id
       )
      join public.student_academic_enrolments e
        on e.institution_id = m.institution_id
       and e.programme_id = m.programme_id
       and e.batch_id = m.batch_id
       and e.semester_id = m.semester_id
       and e.section_id = t.section_id
       and e.status = 'ACTIVE'
       and coalesce(public.operational_scope_visible(e.scope_id), false)
       and coalesce(
         public.timetable_scopes_compatible(m.institution_id, m.scope_id, e.scope_id),
         e.scope_id is not distinct from m.scope_id
       )
      join public.student_profiles sp on sp.id = e.student_profile_id
      where t.material_id = p_id
        and sp.user_id is not null
        and public.user_id_data_class_visible(sp.user_id)
        and coalesce(public.operational_scope_visible(m.scope_id), false)
        -- Recipient must be able to see the material scope (membership), not only data-class match
        and (
          exists (
            select 1
            from public.data_scope_memberships dsm
            where dsm.user_id = sp.user_id
              and dsm.scope_id = m.scope_id
          )
          or e.scope_id is not distinct from m.scope_id
        )
    loop
      if not exists (
        select 1
        from public.notifications n
        where n.institution_id = v_inst
          and n.user_id = v_recipient.user_id
          and n.dedupe_key = v_dedupe || ':' || v_recipient.user_id::text
      ) then
        insert into public.notifications (
          institution_id, scope_id, user_id, event_id, title, body_text, cta_path, importance,
          event_type, category, priority, dedupe_key
        ) values (
          v_inst,
          v_row.scope_id,
          v_recipient.user_id,
          v_event_id,
          'New teaching material available',
          coalesce(v_faculty_name, 'Faculty') || ' published "' || v_row.title || '".',
          '/academics/student/teaching-materials',
          'NORMAL',
          'TEACHING_MATERIAL_PUBLISHED',
          'ACADEMICS',
          'NORMAL',
          v_dedupe || ':' || v_recipient.user_id::text
        );
      end if;

      update public.notification_events
      set recipient_count = (
        select count(*)::int
        from public.notifications n
        where n.event_id = v_event_id
      )
      where id = v_event_id;
    end loop;
  end if;

  return p_id;
end;
$$;

create or replace function public.unpublish_academic_teaching_material(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_faculty uuid := public.current_faculty_profile_id();
  v_actor uuid := auth.uid();
  v_row public.academic_teaching_materials%rowtype;
begin
  if v_actor is null or v_inst is null then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;

  select * into v_row
  from public.academic_teaching_materials
  where id = p_id and institution_id = v_inst
  for update;

  if not found then
    raise exception 'TEACHING_MATERIAL_NOT_FOUND';
  end if;
  if v_row.faculty_profile_id is distinct from v_faculty and not public.is_academic_admin() then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;
  if v_row.status <> 'PUBLISHED' then
    raise exception 'TEACHING_MATERIAL_NOT_PUBLISHED';
  end if;

  update public.academic_teaching_materials
  set status = 'UNPUBLISHED',
      unpublished_at = now(),
      updated_by = v_actor,
      updated_at = now()
  where id = p_id;

  insert into public.academic_teaching_material_events (
    institution_id, material_id, event_type, actor_user_id, details
  ) values (
    v_inst, p_id, 'UNPUBLISHED', v_actor, '{}'::jsonb
  );

  return p_id;
end;
$$;

create or replace function public.archive_academic_teaching_material(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_faculty uuid := public.current_faculty_profile_id();
  v_actor uuid := auth.uid();
  v_row public.academic_teaching_materials%rowtype;
begin
  if v_actor is null or v_inst is null then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;

  select * into v_row
  from public.academic_teaching_materials
  where id = p_id and institution_id = v_inst
  for update;

  if not found then
    raise exception 'TEACHING_MATERIAL_NOT_FOUND';
  end if;
  if v_row.faculty_profile_id is distinct from v_faculty and not public.is_academic_admin() then
    raise exception 'TEACHING_MATERIAL_FORBIDDEN';
  end if;
  if v_row.status = 'ARCHIVED' then
    return p_id;
  end if;

  update public.academic_teaching_materials
  set status = 'ARCHIVED',
      archived_at = now(),
      updated_by = v_actor,
      updated_at = now()
  where id = p_id;

  insert into public.academic_teaching_material_events (
    institution_id, material_id, event_type, actor_user_id, details
  ) values (
    v_inst, p_id, 'ARCHIVED', v_actor, jsonb_build_object('fromStatus', v_row.status)
  );

  return p_id;
end;
$$;

grant select, insert, update, delete on table public.academic_teaching_materials to authenticated, service_role;
grant select, insert, update, delete on table public.academic_teaching_material_targets to authenticated, service_role;
grant select, insert on table public.academic_teaching_material_events to authenticated, service_role;

revoke all on function public.register_academic_teaching_material(
  uuid, text, text, text, uuid, uuid, uuid, uuid, uuid[], text, text, text, bigint, boolean
) from public, anon;
grant execute on function public.register_academic_teaching_material(
  uuid, text, text, text, uuid, uuid, uuid, uuid, uuid[], text, text, text, bigint, boolean
) to authenticated, service_role;

revoke all on function public.update_academic_teaching_material_draft(uuid, text, text, text, uuid[])
  from public, anon;
grant execute on function public.update_academic_teaching_material_draft(uuid, text, text, text, uuid[])
  to authenticated, service_role;

revoke all on function public.publish_academic_teaching_material(uuid) from public, anon;
grant execute on function public.publish_academic_teaching_material(uuid) to authenticated, service_role;

revoke all on function public.unpublish_academic_teaching_material(uuid) from public, anon;
grant execute on function public.unpublish_academic_teaching_material(uuid) to authenticated, service_role;

revoke all on function public.archive_academic_teaching_material(uuid) from public, anon;
grant execute on function public.archive_academic_teaching_material(uuid) to authenticated, service_role;

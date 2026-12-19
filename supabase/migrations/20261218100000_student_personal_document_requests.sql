-- =============================================================================
-- Additive Migration: 1-to-1 Student Personal Document Requests
-- =============================================================================
-- Adds optional student_profile_id targeting to academic_document_requirements
-- so Academics Admin can request a specific personal document from one student
-- without broadcasting to an entire batch, while preserving batch-wide requests.
-- Pending explicit Owner approval before Production apply.
-- =============================================================================

alter table public.academic_document_requirements
  add column if not exists student_profile_id uuid
    references public.student_profiles (id) on delete restrict;

create index if not exists academic_document_requirements_student_profile_idx
  on public.academic_document_requirements (institution_id, student_profile_id, status)
  where student_profile_id is not null;

-- 1-to-1 student match when student_profile_id is set; group match otherwise.
create or replace function public.academic_document_requirement_matches_student(
  p_requirement_id uuid,
  p_student_profile_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $match$
  select exists (
    select 1
    from public.academic_document_requirements r
    join public.student_profiles sp
      on sp.id = p_student_profile_id
     and sp.institution_id = r.institution_id
    left join public.student_academic_enrolments e
      on e.student_profile_id = p_student_profile_id
     and e.institution_id = r.institution_id
     and e.status = 'ACTIVE'
    left join public.sections sec
      on sec.id = e.section_id
    left join public.batches b
      on b.id = e.batch_id
    where r.id = p_requirement_id
      and r.status = 'ACTIVE'
      and (
        (r.student_profile_id is not null and r.student_profile_id = p_student_profile_id)
        or (
          r.student_profile_id is null
          and e.id is not null
          and (r.campus_id is null or r.campus_id = sec.campus_id)
          and (r.programme_id is null or r.programme_id = e.programme_id)
          and (r.academic_year_id is null or r.academic_year_id = b.academic_year_id)
          and (r.batch_id is null or r.batch_id = e.batch_id)
          and (r.semester_id is null or r.semester_id = e.semester_id)
          and (r.section_id is null or r.section_id = e.section_id)
        )
      )
  );
$match$;

revoke all on function public.academic_document_requirement_matches_student(uuid, uuid)
  from public, anon;
grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;

-- Extend upsert_academic_document_requirement with optional p_student_profile_id.
drop function if exists public.upsert_academic_document_requirement(
  uuid, text, text, text, text, uuid, uuid, uuid, uuid, uuid, uuid, timestamptz, text[], integer, integer
);

create or replace function public.upsert_academic_document_requirement(
  p_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_requirement_level text,
  p_campus_id uuid,
  p_programme_id uuid,
  p_academic_year_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_due_at timestamptz,
  p_allowed_mime_types text[],
  p_max_file_size_bytes integer,
  p_display_order integer,
  p_student_profile_id uuid default null
)
returns public.academic_document_requirements
language plpgsql
security definer
set search_path = public
as $upsert$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_actor uuid := auth.uid();
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_category text := upper(nullif(btrim(coalesce(p_category, '')), ''));
  v_level text := upper(nullif(btrim(coalesce(p_requirement_level, '')), ''));
  v_mimes text[] := coalesce(p_allowed_mime_types, array['application/pdf', 'image/jpeg', 'image/png']);
  v_size integer := coalesce(p_max_file_size_bytes, 5242880);
  v_order integer := coalesce(p_display_order, 100);
  v_student_user_id uuid;
  v_before public.academic_document_requirements%rowtype;
  v_row public.academic_document_requirements%rowtype;
begin
  if v_actor is null or not public.current_app_user_is_active() or v_inst is null then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;
  if not public.is_academic_admin() then
    raise exception 'COMPLIANCE_FORBIDDEN' using errcode = 'P0001';
  end if;

  if v_title is null or char_length(v_title) > 200 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_description is not null and char_length(v_description) > 2000 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_category is null or v_category not in (
    'STUDENT_CERTIFICATE',
    'STUDENT_ACADEMIC_RECORD',
    'STUDENT_SUPPORTING_FILE',
    'STUDENT_INSTITUTIONAL'
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_level is null or v_level not in ('REQUIRED', 'OPTIONAL') then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if cardinality(v_mimes) = 0 or not (v_mimes <@ array['application/pdf', 'image/jpeg', 'image/png']::text[]) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_size < 1 or v_size > 5242880 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if v_order < 0 then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  if p_campus_id is not null and not exists (
    select 1 from public.campuses c where c.id = p_campus_id and c.institution_id = v_inst
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_programme_id is not null and not exists (
    select 1 from public.programmes p where p.id = p_programme_id and p.institution_id = v_inst
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_academic_year_id is not null and not exists (
    select 1 from public.academic_years y where y.id = p_academic_year_id and y.institution_id = v_inst
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_batch_id is not null and not exists (
    select 1 from public.batches b
    where b.id = p_batch_id and b.institution_id = v_inst
      and (p_programme_id is null or b.programme_id = p_programme_id)
      and (p_academic_year_id is null or b.academic_year_id = p_academic_year_id)
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_semester_id is not null and not exists (
    select 1 from public.semesters s
    where s.id = p_semester_id and s.institution_id = v_inst
      and (p_programme_id is null or s.programme_id = p_programme_id)
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_section_id is not null and not exists (
    select 1 from public.sections sec
    where sec.id = p_section_id and sec.institution_id = v_inst
      and (p_batch_id is null or sec.batch_id = p_batch_id)
      and (p_semester_id is null or sec.semester_id = p_semester_id)
      and (p_campus_id is null or sec.campus_id = p_campus_id)
  ) then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;
  if p_student_profile_id is not null then
    select sp.user_id into v_student_user_id
    from public.student_profiles sp
    where sp.id = p_student_profile_id
      and sp.institution_id = v_inst
      and sp.status = 'ACTIVE';
    if v_student_user_id is null or not public.user_id_data_class_visible(v_student_user_id) then
      raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
    end if;
  end if;

  if p_id is null then
    insert into public.academic_document_requirements (
      institution_id, title, description, category, requirement_level,
      campus_id, programme_id, academic_year_id, batch_id, semester_id, section_id,
      student_profile_id,
      due_at, allowed_mime_types, max_file_size_bytes, display_order,
      status, created_by, updated_by
    ) values (
      v_inst, v_title, v_description, v_category, v_level,
      p_campus_id, p_programme_id, p_academic_year_id, p_batch_id, p_semester_id, p_section_id,
      p_student_profile_id,
      p_due_at, v_mimes, v_size, v_order,
      'ACTIVE', v_actor, v_actor
    )
    returning * into v_row;

    perform public.academic_compliance_write_audit(
      'ACADEMIC_DOCUMENT_REQUIREMENT_CREATED',
      'ACADEMIC_DOCUMENT_REQUIREMENT',
      v_row.id,
      null,
      to_jsonb(v_row),
      null
    );
    return v_row;
  end if;

  select * into v_before
  from public.academic_document_requirements
  where id = p_id and institution_id = v_inst
  for update;
  if not found then
    raise exception 'COMPLIANCE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_before.status <> 'ACTIVE' then
    raise exception 'COMPLIANCE_VALIDATION' using errcode = 'P0001';
  end if;

  update public.academic_document_requirements
  set title = v_title,
      description = v_description,
      category = v_category,
      requirement_level = v_level,
      campus_id = p_campus_id,
      programme_id = p_programme_id,
      academic_year_id = p_academic_year_id,
      batch_id = p_batch_id,
      semester_id = p_semester_id,
      section_id = p_section_id,
      student_profile_id = p_student_profile_id,
      due_at = p_due_at,
      allowed_mime_types = v_mimes,
      max_file_size_bytes = v_size,
      display_order = v_order,
      updated_by = v_actor
  where id = p_id and institution_id = v_inst
  returning * into v_row;

  perform public.academic_compliance_write_audit(
    'ACADEMIC_DOCUMENT_REQUIREMENT_UPDATED',
    'ACADEMIC_DOCUMENT_REQUIREMENT',
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    null
  );
  return v_row;
end;
$upsert$;

revoke all on function public.upsert_academic_document_requirement(
  uuid, text, text, text, text, uuid, uuid, uuid, uuid, uuid, uuid, timestamptz, text[], integer, integer, uuid
) from public, anon;
grant execute on function public.upsert_academic_document_requirement(
  uuid, text, text, text, text, uuid, uuid, uuid, uuid, uuid, uuid, timestamptz, text[], integer, integer, uuid
) to authenticated;

create or replace function public.record_academic_user_notification_fanout(
  p_event_key text,
  p_source_entity_id uuid,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_actor_class text := public.current_actor_data_class();
  v_actor_default uuid := public.current_actor_default_scope_id();
  v_scope uuid;
  v_source_type text;
  v_title text;
  v_body text;
  v_cta text;
  v_dedupe text;
  v_event_id uuid;
  v_ok boolean := false;
  v_campus_id uuid;
  v_programme_id uuid;
  v_academic_year_id uuid;
  v_batch_id uuid;
  v_semester_id uuid;
  v_section_id uuid;
  v_assessment_id uuid;
  v_faculty_user uuid;
  v_student_user uuid;
  v_student_profile_id uuid;
  v_label text;
  v_label2 text;
  v_desc text;
  v_due_at timestamptz;
  v_review_reason text;
  v_sub_status text;
  v_sub_version integer;
  v_marks_status text;
  v_reviewed_by uuid;
  v_corr_status text;
  v_session_id uuid;
  v_rec record;
  v_recipient_count integer := 0;
begin
  if v_actor is null
     or not coalesce(public.current_app_user_is_active(), false)
     or v_inst is null
     or v_actor_class = 'UNKNOWN' then
    raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
  end if;

  if p_event_key is null or p_source_entity_id is null then
    raise exception 'NOTIFICATION_VALIDATION';
  end if;

  if p_event_key not in (
    'SUBJECT_FACULTY_ASSIGNED',
    'CLASS_TEACHER_ASSIGNED',
    'MENTOR_ASSIGNED',
    'ATTENDANCE_CORRECTION_REQUESTED',
    'ATTENDANCE_CORRECTION_DECIDED',
    'MARKS_SUBMITTED',
    'MARKS_LOCKED',
    'MARKS_CORRECTION_REQUESTED',
    'MARKS_CORRECTION_DECIDED',
    'DOCUMENT_REQUESTED',
    'DOCUMENT_SUBMITTED',
    'DOCUMENT_VERIFIED',
    'DOCUMENT_REJECTED',
    'STUDENT_ENROLLED'
  ) then
    raise exception 'NOTIFICATION_EVENT_NOT_ALLOWED';
  end if;

  create temporary table if not exists _tmp_acad_notif_targets (
    user_id uuid primary key,
    cta_path text not null
  ) on commit drop;
  truncate table _tmp_acad_notif_targets;

  if p_event_key = 'SUBJECT_FACULTY_ASSIGNED' then
    v_source_type := 'FACULTY_ASSIGNMENT';
    select a.scope_id, a.programme_id, a.batch_id, a.semester_id, a.section_id, fp.user_id
      into v_scope, v_programme_id, v_batch_id, v_semester_id, v_section_id, v_faculty_user
    from public.faculty_assignments a
    join public.faculty_profiles fp on fp.id = a.faculty_profile_id
    where a.id = p_source_entity_id
      and a.institution_id = v_inst
      and a.status = 'ACTIVE'
      and coalesce(public.operational_scope_visible(a.scope_id), false);
    if v_faculty_user is null then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    v_ok := coalesce(public.is_academic_admin(), false)
      or (
        coalesce(public.is_faculty_coordinator(), false)
        and coalesce(public.coordinator_has_scope(v_programme_id, v_batch_id, v_semester_id, v_section_id), false)
      );
    if not v_ok then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    select s.campus_id into v_campus_id from public.sections s where s.id = v_section_id;
    if v_campus_id is null or not coalesce(public.current_app_user_has_campus_access(v_campus_id), false) then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    v_title := 'Subject teaching assignment';
    v_body := 'You have been assigned as subject faculty for a class section.';
    v_cta := '/academics/faculty/timetable';
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    values (v_faculty_user, v_cta) on conflict do nothing;

  elsif p_event_key = 'CLASS_TEACHER_ASSIGNED' then
    v_source_type := 'SECTION_CLASS_TEACHER_ASSIGNMENT';
    select a.scope_id, a.section_id, a.faculty_user_id
      into v_scope, v_section_id, v_faculty_user
    from public.section_class_teacher_assignments a
    where a.id = p_source_entity_id
      and a.institution_id = v_inst
      and a.status = 'ACTIVE'
      and coalesce(public.operational_scope_visible(a.scope_id), false);
    if v_faculty_user is null then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    select s.campus_id, s.batch_id, s.semester_id, b.programme_id
      into v_campus_id, v_batch_id, v_semester_id, v_programme_id
    from public.sections s
    join public.batches b on b.id = s.batch_id
    where s.id = v_section_id;
    v_ok := coalesce(public.is_academic_admin(), false)
      or (
        coalesce(public.is_faculty_coordinator(), false)
        and coalesce(public.coordinator_has_scope(v_programme_id, v_batch_id, v_semester_id, v_section_id), false)
      );
    if not v_ok or v_campus_id is null
       or not coalesce(public.current_app_user_has_campus_access(v_campus_id), false) then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    v_title := 'Class teacher assignment';
    v_body := 'You have been assigned as class teacher for a section.';
    v_cta := '/academics/faculty/class-students';
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    values (v_faculty_user, v_cta) on conflict do nothing;

  elsif p_event_key = 'MENTOR_ASSIGNED' then
    v_source_type := 'ACADEMIC_HOUSE_MENTOR_ASSIGNMENT';
    select a.scope_id, a.faculty_user_id, h.campus_id
      into v_scope, v_faculty_user, v_campus_id
    from public.academic_house_mentor_assignments a
    join public.academic_houses h on h.id = a.house_id
    where a.id = p_source_entity_id
      and a.institution_id = v_inst
      and a.status = 'ACTIVE'
      and coalesce(public.operational_scope_visible(a.scope_id), false);
    if v_faculty_user is null then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    v_ok := coalesce(public.is_academic_admin(), false)
      or coalesce(public.is_faculty_coordinator(), false);
    if not v_ok or v_campus_id is null
       or not coalesce(public.current_app_user_has_campus_access(v_campus_id), false) then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    v_title := 'House mentor assignment';
    v_body := 'You have been assigned as an academic house mentor.';
    v_cta := '/academics/faculty/mentees';
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    values (v_faculty_user, v_cta) on conflict do nothing;

  elsif p_event_key = 'ATTENDANCE_CORRECTION_REQUESTED' then
    v_source_type := 'ACADEMIC_ATTENDANCE_CORRECTION_REQUEST';
    select c.scope_id, c.requested_by, c.attendance_session_id
      into v_scope, v_faculty_user, v_session_id
    from public.academic_attendance_correction_requests c
    where c.id = p_source_entity_id
      and c.institution_id = v_inst
      and coalesce(public.operational_scope_visible(c.scope_id), false);
    if not found then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    v_ok := (v_faculty_user = v_actor)
      or coalesce(public.is_academic_admin(), false)
      or coalesce(public.is_faculty_coordinator(), false);
    if not v_ok then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    select s.campus_id
      into v_campus_id
    from public.attendance_sessions ats
    join public.sections s on s.id = ats.section_id
    where ats.id = v_session_id;

    v_title := 'Attendance correction requested';
    v_body := 'An attendance correction request needs review.';
    v_cta := '/academics/admin/attendance';

    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct u.id, '/academics/admin/attendance'
    from public.users u
    where u.institution_id = v_inst
      and u.status = 'ACTIVE'
      and public.user_id_data_class_visible(u.id)
      and (
        exists (
          select 1 from public.user_module_roles umr
          join public.modules m on m.id = umr.module_id
          join public.roles r on r.id = umr.role_id
          where umr.user_id = u.id and umr.institution_id = v_inst
            and umr.status = 'ACTIVE' and m.code = 'ACADEMICS'
            and r.code in ('MODULE_ADMIN', 'SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code in ('SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
      )
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = u.id and uca.campus_id = v_campus_id and uca.status = 'ACTIVE'
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code = 'GLOBAL_SUPER_ADMIN'
        )
      )
    on conflict do nothing;

    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct umr.user_id, '/academics/coordinator/attendance'
    from public.user_module_roles umr
    join public.modules m on m.id = umr.module_id
    join public.roles r on r.id = umr.role_id
    join public.users u on u.id = umr.user_id
    where umr.institution_id = v_inst and umr.status = 'ACTIVE' and u.status = 'ACTIVE'
      and m.code = 'ACADEMICS' and r.code = 'FACULTY_COORDINATOR'
      and public.user_id_data_class_visible(umr.user_id)
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = umr.user_id and uca.campus_id = v_campus_id and uca.status = 'ACTIVE'
        )
      )
    on conflict do nothing;

  elsif p_event_key = 'ATTENDANCE_CORRECTION_DECIDED' then
    v_source_type := 'ACADEMIC_ATTENDANCE_CORRECTION_REQUEST';
    select c.scope_id, c.requested_by, c.status, c.reviewed_by
      into v_scope, v_faculty_user, v_corr_status, v_reviewed_by
    from public.academic_attendance_correction_requests c
    where c.id = p_source_entity_id
      and c.institution_id = v_inst
      and c.status in ('APPROVED', 'REJECTED')
      and coalesce(public.operational_scope_visible(c.scope_id), false);
    if v_faculty_user is null then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    v_ok := coalesce(public.is_academic_admin(), false)
      or coalesce(public.is_faculty_coordinator(), false)
      or (v_reviewed_by is not null and v_reviewed_by = v_actor);
    if not v_ok then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    v_title := 'Attendance correction decided';
    v_body := 'Your attendance correction request was ' || lower(coalesce(v_corr_status, 'updated')) || '.';
    v_cta := '/academics/faculty/attendance';
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    values (v_faculty_user, v_cta) on conflict do nothing;

  elsif p_event_key = 'MARKS_SUBMITTED' then
    v_source_type := 'ACADEMIC_ASSESSMENT';
    select a.scope_id, a.title, a.programme_id, a.batch_id, a.semester_id, a.section_id,
           a.marks_submitted_by, a.marks_status
      into v_scope, v_label, v_programme_id, v_batch_id, v_semester_id, v_section_id,
           v_faculty_user, v_marks_status
    from public.academic_assessments a
    where a.id = p_source_entity_id
      and a.institution_id = v_inst
      and coalesce(public.operational_scope_visible(a.scope_id), false);
    if not found or v_marks_status is distinct from 'SUBMITTED' then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    v_ok := coalesce(public.is_academic_admin(), false)
      or coalesce(public.is_faculty_coordinator(), false)
      or (v_faculty_user is not null and v_faculty_user = v_actor)
      or public.current_faculty_profile_id() is not null;
    if not v_ok then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    if v_section_id is not null then
      select s.campus_id into v_campus_id from public.sections s where s.id = v_section_id;
      if v_campus_id is not null
         and not coalesce(public.current_app_user_has_campus_access(v_campus_id), false)
         and not coalesce(public.is_academic_admin(), false) then
        raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
      end if;
    end if;

    v_title := 'Marks submitted for review';
    v_body := coalesce(nullif(btrim(v_label), ''), 'An examination') || ' marks were submitted for review.';
    v_cta := '/academics/admin/marks/' || p_source_entity_id::text;

    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct u.id, '/academics/admin/marks/' || p_source_entity_id::text
    from public.users u
    where u.institution_id = v_inst and u.status = 'ACTIVE'
      and public.user_id_data_class_visible(u.id)
      and (
        exists (
          select 1 from public.user_module_roles umr
          join public.modules m on m.id = umr.module_id
          join public.roles r on r.id = umr.role_id
          where umr.user_id = u.id and umr.institution_id = v_inst
            and umr.status = 'ACTIVE' and m.code = 'ACADEMICS'
            and r.code in ('MODULE_ADMIN', 'SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code in ('SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
      )
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = u.id and uca.campus_id = v_campus_id and uca.status = 'ACTIVE'
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code = 'GLOBAL_SUPER_ADMIN'
        )
      )
    on conflict do nothing;

    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct umr.user_id, '/academics/coordinator/marks/' || p_source_entity_id::text
    from public.user_module_roles umr
    join public.modules m on m.id = umr.module_id
    join public.roles r on r.id = umr.role_id
    join public.users u on u.id = umr.user_id
    where umr.institution_id = v_inst and umr.status = 'ACTIVE' and u.status = 'ACTIVE'
      and m.code = 'ACADEMICS' and r.code = 'FACULTY_COORDINATOR'
      and public.user_id_data_class_visible(umr.user_id)
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = umr.user_id and uca.campus_id = v_campus_id and uca.status = 'ACTIVE'
        )
      )
      and exists (
        select 1 from public.coordinator_scopes cs
        where cs.user_id = umr.user_id and cs.institution_id = v_inst and cs.status = 'ACTIVE'
          and (cs.programme_id is null or cs.programme_id = v_programme_id)
          and (cs.batch_id is null or cs.batch_id = v_batch_id)
          and (cs.semester_id is null or cs.semester_id = v_semester_id)
          and (cs.section_id is null or cs.section_id = v_section_id)
      )
    on conflict do nothing;

  elsif p_event_key = 'MARKS_LOCKED' then
    v_source_type := 'ACADEMIC_ASSESSMENT';
    select a.scope_id, a.title, a.programme_id, a.batch_id, a.semester_id, a.section_id, a.marks_status
      into v_scope, v_label, v_programme_id, v_batch_id, v_semester_id, v_section_id, v_marks_status
    from public.academic_assessments a
    where a.id = p_source_entity_id
      and a.institution_id = v_inst
      and coalesce(public.operational_scope_visible(a.scope_id), false);
    if not found or v_marks_status is distinct from 'LOCKED' then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    v_ok := coalesce(public.is_academic_admin(), false)
      or (
        coalesce(public.is_faculty_coordinator(), false)
        and coalesce(public.coordinator_has_scope(v_programme_id, v_batch_id, v_semester_id, v_section_id), false)
      );
    if not v_ok then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    select s.campus_id into v_campus_id from public.sections s where s.id = v_section_id;
    if v_campus_id is not null and not coalesce(public.current_app_user_has_campus_access(v_campus_id), false) then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;

    v_title := 'Marks locked and ready to publish';
    v_body := coalesce(nullif(btrim(v_label), ''), 'An examination') || ' marks have been locked and are ready for publication.';
    v_cta := '/academics/admin/marks/' || p_source_entity_id::text;

    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct u.id, v_cta
    from public.users u
    where u.institution_id = v_inst and u.status = 'ACTIVE'
      and public.user_id_data_class_visible(u.id)
      and (
        exists (
          select 1 from public.user_module_roles umr
          join public.modules m on m.id = umr.module_id
          join public.roles r on r.id = umr.role_id
          where umr.user_id = u.id and umr.institution_id = v_inst
            and umr.status = 'ACTIVE' and m.code = 'ACADEMICS'
            and r.code in ('MODULE_ADMIN', 'SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code in ('SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
      )
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = u.id and uca.campus_id = v_campus_id and uca.status = 'ACTIVE'
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code = 'GLOBAL_SUPER_ADMIN'
        )
      )
    on conflict do nothing;

  elsif p_event_key = 'MARKS_CORRECTION_REQUESTED' then
    v_source_type := 'ACADEMIC_ASSESSMENT_MARK_CORRECTION_REQUEST';
    select req.assessment_id, req.requested_by, req.status,
           a.scope_id, a.title, a.programme_id, a.batch_id, a.semester_id, a.section_id
      into v_assessment_id, v_faculty_user, v_corr_status,
           v_scope, v_label, v_programme_id, v_batch_id, v_semester_id, v_section_id
    from public.academic_assessment_mark_correction_requests req
    join public.academic_assessments a on a.id = req.assessment_id
    where req.id = p_source_entity_id
      and req.institution_id = v_inst
      and a.institution_id = v_inst
      and coalesce(public.operational_scope_visible(a.scope_id), false);
    if not found or v_corr_status <> 'PENDING' then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    v_ok := (v_faculty_user = v_actor)
      or coalesce(public.is_academic_admin(), false)
      or coalesce(public.is_faculty_coordinator(), false);
    if not v_ok then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    select s.campus_id into v_campus_id from public.sections s where s.id = v_section_id;

    v_title := 'Marks correction requested';
    v_body := 'A marks correction request was submitted for ' || coalesce(nullif(btrim(v_label), ''), 'an examination') || '.';
    v_cta := '/academics/admin/marks/' || v_assessment_id::text;

    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct u.id, '/academics/admin/marks/' || v_assessment_id::text
    from public.users u
    where u.institution_id = v_inst and u.status = 'ACTIVE'
      and public.user_id_data_class_visible(u.id)
      and (
        exists (
          select 1 from public.user_module_roles umr
          join public.modules m on m.id = umr.module_id
          join public.roles r on r.id = umr.role_id
          where umr.user_id = u.id and umr.institution_id = v_inst
            and umr.status = 'ACTIVE' and m.code = 'ACADEMICS'
            and r.code in ('MODULE_ADMIN', 'SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code in ('SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
      )
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = u.id and uca.campus_id = v_campus_id and uca.status = 'ACTIVE'
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code = 'GLOBAL_SUPER_ADMIN'
        )
      )
    on conflict do nothing;

    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct umr.user_id, '/academics/coordinator/marks/' || v_assessment_id::text
    from public.user_module_roles umr
    join public.modules m on m.id = umr.module_id
    join public.roles r on r.id = umr.role_id
    join public.users u on u.id = umr.user_id
    where umr.institution_id = v_inst and umr.status = 'ACTIVE' and u.status = 'ACTIVE'
      and m.code = 'ACADEMICS' and r.code = 'FACULTY_COORDINATOR'
      and public.user_id_data_class_visible(umr.user_id)
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = umr.user_id and uca.campus_id = v_campus_id and uca.status = 'ACTIVE'
        )
      )
      and exists (
        select 1 from public.coordinator_scopes cs
        where cs.user_id = umr.user_id and cs.institution_id = v_inst and cs.status = 'ACTIVE'
          and (cs.programme_id is null or cs.programme_id = v_programme_id)
          and (cs.batch_id is null or cs.batch_id = v_batch_id)
          and (cs.semester_id is null or cs.semester_id = v_semester_id)
          and (cs.section_id is null or cs.section_id = v_section_id)
      )
    on conflict do nothing;

  elsif p_event_key = 'MARKS_CORRECTION_DECIDED' then
    v_source_type := 'ACADEMIC_ASSESSMENT_MARK_CORRECTION_REQUEST';
    select req.assessment_id, req.requested_by, req.status, req.reviewed_by, a.scope_id, a.title
      into v_assessment_id, v_faculty_user, v_corr_status, v_reviewed_by, v_scope, v_label
    from public.academic_assessment_mark_correction_requests req
    join public.academic_assessments a on a.id = req.assessment_id
    where req.id = p_source_entity_id
      and req.institution_id = v_inst
      and req.status in ('APPROVED', 'REJECTED')
      and coalesce(public.operational_scope_visible(a.scope_id), false);
    if not found or v_faculty_user is null then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    v_ok := coalesce(public.is_academic_admin(), false)
      or coalesce(public.is_faculty_coordinator(), false)
      or (v_reviewed_by is not null and v_reviewed_by = v_actor);
    if not v_ok then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;

    v_title := 'Marks correction ' || lower(v_corr_status);
    v_body := 'Your marks correction request for ' || coalesce(nullif(btrim(v_label), ''), 'an examination')
      || ' was ' || lower(v_corr_status) || '.';
    v_cta := '/academics/faculty/marks/' || v_assessment_id::text;
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    values (v_faculty_user, v_cta) on conflict do nothing;

  elsif p_event_key = 'DOCUMENT_REQUESTED' then
    v_source_type := 'ACADEMIC_DOCUMENT_REQUIREMENT';
    if not coalesce(public.is_academic_admin(), false) then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    select r.title, r.description, r.due_at, r.campus_id, r.programme_id, r.academic_year_id,
           r.batch_id, r.semester_id, r.section_id, r.student_profile_id
      into v_label, v_desc, v_due_at, v_campus_id, v_programme_id, v_academic_year_id,
           v_batch_id, v_semester_id, v_section_id, v_student_profile_id
    from public.academic_document_requirements r
    where r.id = p_source_entity_id
      and r.institution_id = v_inst
      and r.status = 'ACTIVE';
    if not found then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    if v_campus_id is not null
       and not coalesce(public.current_app_user_has_campus_access(v_campus_id), false) then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;

    v_scope := v_actor_default;
    v_title := 'Document requested: ' || coalesce(nullif(btrim(v_label), ''), 'Required document');
    v_body := coalesce(nullif(btrim(v_desc), ''), 'Please upload the requested document in your Documents section.')
      || case when v_due_at is not null then ' Due by ' || to_char(v_due_at at time zone 'Asia/Kolkata', 'DD/MM/YY') || '.' else '' end;
    v_cta := '/academics/student/documents';

    if v_student_profile_id is not null then
      insert into _tmp_acad_notif_targets (user_id, cta_path)
      select distinct sp.user_id, v_cta
      from public.student_profiles sp
      join public.users u on u.id = sp.user_id
      where sp.id = v_student_profile_id
        and sp.institution_id = v_inst
        and sp.status = 'ACTIVE'
        and u.status = 'ACTIVE'
        and public.user_id_data_class_visible(sp.user_id)
      on conflict do nothing;
    else
      insert into _tmp_acad_notif_targets (user_id, cta_path)
      select distinct sp.user_id, v_cta
      from public.student_academic_enrolments e
      join public.student_profiles sp on sp.id = e.student_profile_id
      join public.users u on u.id = sp.user_id
      join public.sections s on s.id = e.section_id
      join public.batches b on b.id = e.batch_id
      where e.institution_id = v_inst and e.status = 'ACTIVE' and sp.status = 'ACTIVE' and u.status = 'ACTIVE'
        and coalesce(public.operational_scope_visible(e.scope_id), false)
        and public.user_id_data_class_visible(sp.user_id)
        and (v_campus_id is null or s.campus_id = v_campus_id)
        and (v_programme_id is null or e.programme_id = v_programme_id)
        and (v_academic_year_id is null or b.academic_year_id = v_academic_year_id)
        and (v_batch_id is null or e.batch_id = v_batch_id)
        and (v_semester_id is null or e.semester_id = v_semester_id)
        and (v_section_id is null or e.section_id = v_section_id)
      on conflict do nothing;
    end if;

  elsif p_event_key = 'DOCUMENT_SUBMITTED' then
    v_source_type := 'ACADEMIC_DOCUMENT_SUBMISSION';
    select sub.scope_id, sub.student_profile_id, sub.status, sub.version, req.title, sp.user_id, sp.full_name
      into v_scope, v_student_profile_id, v_sub_status, v_sub_version, v_label, v_student_user, v_label2
    from public.academic_document_submissions sub
    join public.academic_document_requirements req on req.id = sub.requirement_id
    join public.student_profiles sp on sp.id = sub.student_profile_id
    where sub.id = p_source_entity_id
      and sub.institution_id = v_inst
      and coalesce(public.operational_scope_visible(sub.scope_id), false);
    if not found or v_student_user is null then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    if v_student_user <> v_actor and not coalesce(public.is_academic_admin(), false) then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;

    select e.programme_id, e.batch_id, e.semester_id, e.section_id, s.campus_id
      into v_programme_id, v_batch_id, v_semester_id, v_section_id, v_campus_id
    from public.student_academic_enrolments e
    join public.sections s on s.id = e.section_id
    where e.student_profile_id = v_student_profile_id
      and e.institution_id = v_inst
      and e.status = 'ACTIVE'
    order by e.effective_from desc
    limit 1;

    v_title := 'Student document uploaded';
    v_body := coalesce(nullif(btrim(v_label2), ''), 'A student') || ' uploaded "'
      || coalesce(nullif(btrim(v_label), ''), 'a requested document') || '" for review.';
    v_cta := '/academics/admin/documents';

    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct u.id, '/academics/admin/documents'
    from public.users u
    where u.institution_id = v_inst and u.status = 'ACTIVE'
      and public.user_id_data_class_visible(u.id)
      and (
        exists (
          select 1 from public.user_module_roles umr
          join public.modules m on m.id = umr.module_id
          join public.roles r on r.id = umr.role_id
          where umr.user_id = u.id and umr.institution_id = v_inst
            and umr.status = 'ACTIVE' and m.code = 'ACADEMICS'
            and r.code in ('MODULE_ADMIN', 'SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code in ('SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
      )
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = u.id and uca.campus_id = v_campus_id and uca.status = 'ACTIVE'
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code = 'GLOBAL_SUPER_ADMIN'
        )
      )
    on conflict do nothing;

    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct umr.user_id, '/academics/coordinator/documents'
    from public.user_module_roles umr
    join public.modules m on m.id = umr.module_id
    join public.roles r on r.id = umr.role_id
    join public.users u on u.id = umr.user_id
    where umr.institution_id = v_inst and umr.status = 'ACTIVE' and u.status = 'ACTIVE'
      and m.code = 'ACADEMICS' and r.code = 'FACULTY_COORDINATOR'
      and public.user_id_data_class_visible(umr.user_id)
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = umr.user_id and uca.campus_id = v_campus_id and uca.status = 'ACTIVE'
        )
      )
      and exists (
        select 1 from public.coordinator_scopes cs
        where cs.user_id = umr.user_id and cs.institution_id = v_inst and cs.status = 'ACTIVE'
          and (cs.programme_id is null or cs.programme_id = v_programme_id)
          and (cs.batch_id is null or cs.batch_id = v_batch_id)
          and (cs.semester_id is null or cs.semester_id = v_semester_id)
          and (cs.section_id is null or cs.section_id = v_section_id)
      )
    on conflict do nothing;

  elsif p_event_key in ('DOCUMENT_VERIFIED', 'DOCUMENT_REJECTED') then
    v_source_type := 'ACADEMIC_DOCUMENT_SUBMISSION';
    select sub.scope_id, sub.student_profile_id, sub.status, sub.version, sub.review_reason,
           req.title, sp.user_id
      into v_scope, v_student_profile_id, v_sub_status, v_sub_version, v_review_reason,
           v_label, v_student_user
    from public.academic_document_submissions sub
    join public.academic_document_requirements req on req.id = sub.requirement_id
    join public.student_profiles sp on sp.id = sub.student_profile_id
    where sub.id = p_source_entity_id
      and sub.institution_id = v_inst
      and coalesce(public.operational_scope_visible(sub.scope_id), false);
    if not found or v_student_user is null then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    if p_event_key = 'DOCUMENT_VERIFIED' and v_sub_status <> 'VERIFIED' then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    if p_event_key = 'DOCUMENT_REJECTED' and v_sub_status not in ('REJECTED', 'CORRECTION_REQUIRED') then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    v_ok := coalesce(public.is_academic_admin(), false)
      or (
        coalesce(public.is_faculty_coordinator(), false)
        and coalesce(public.academic_compliance_coordinator_can_review_student(v_student_profile_id), false)
      );
    if not v_ok then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;

    v_cta := '/academics/student/documents';
    if p_event_key = 'DOCUMENT_VERIFIED' then
      v_title := 'Document verified: ' || coalesce(nullif(btrim(v_label), ''), 'Document');
      v_body := 'Your uploaded document "' || coalesce(nullif(btrim(v_label), ''), 'Document') || '" has been verified.';
    else
      v_title := 'Document action required: ' || coalesce(nullif(btrim(v_label), ''), 'Document');
      v_body := 'Your uploaded document "' || coalesce(nullif(btrim(v_label), ''), 'Document') || '" requires attention.'
        || case when nullif(btrim(coalesce(v_review_reason, '')), '') is not null
                then ' Reason: ' || btrim(v_review_reason) else '' end;
    end if;
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    values (v_student_user, v_cta) on conflict do nothing;

  elsif p_event_key = 'STUDENT_ENROLLED' then
    v_source_type := 'STUDENT_ACADEMIC_ENROLMENT';
    select e.scope_id, e.programme_id, e.batch_id, e.semester_id, e.section_id,
           sp.user_id, s.campus_id, p.name, s.name
      into v_scope, v_programme_id, v_batch_id, v_semester_id, v_section_id,
           v_student_user, v_campus_id, v_label, v_label2
    from public.student_academic_enrolments e
    join public.student_profiles sp on sp.id = e.student_profile_id
    join public.sections s on s.id = e.section_id
    join public.programmes p on p.id = e.programme_id
    where e.id = p_source_entity_id
      and e.institution_id = v_inst
      and e.status = 'ACTIVE'
      and coalesce(public.operational_scope_visible(e.scope_id), false);
    if not found or v_student_user is null then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    v_ok := coalesce(public.is_academic_admin(), false)
      or (
        coalesce(public.is_faculty_coordinator(), false)
        and coalesce(public.coordinator_has_scope(v_programme_id, v_batch_id, v_semester_id, v_section_id), false)
      );
    if not v_ok or v_campus_id is null
       or not coalesce(public.current_app_user_has_campus_access(v_campus_id), false) then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;

    v_title := 'Academic placement updated';
    v_body := 'Your active academic enrolment is set to '
      || coalesce(nullif(btrim(v_label), ''), 'your programme')
      || ' · Section ' || coalesce(nullif(btrim(v_label2), ''), 'assigned') || '.';
    v_cta := '/academics/student/profile';
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    values (v_student_user, v_cta) on conflict do nothing;
  end if;

  if v_scope is null then
    v_scope := v_actor_default;
  end if;
  if v_scope is null or not coalesce(public.operational_scope_visible(v_scope), false) then
    raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
  end if;
  if v_actor_class = 'REAL' and v_scope is distinct from v_actor_default then
    raise exception 'NOTIFICATION_SCOPE_INCOMPATIBLE';
  end if;

  select count(*) into v_recipient_count from _tmp_acad_notif_targets;
  if v_recipient_count = 0 then
    raise exception 'NOTIFICATION_NO_RECIPIENTS';
  end if;

  if p_event_key in ('DOCUMENT_SUBMITTED', 'DOCUMENT_VERIFIED', 'DOCUMENT_REJECTED') and v_sub_version is not null then
    v_dedupe := lower(p_event_key) || ':' || p_source_entity_id::text || ':v' || v_sub_version::text;
  else
    v_dedupe := lower(p_event_key) || ':' || p_source_entity_id::text;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_inst::text || ':' || v_dedupe, 0));

  select ne.id into v_event_id
  from public.notification_events ne
  where ne.institution_id = v_inst and ne.dedupe_key = v_dedupe
  limit 1;

  if v_event_id is null then
    begin
      insert into public.notification_events (
        institution_id, scope_id, event_key, source_entity_type, source_entity_id, actor_user_id,
        title, body_text, cta_path, importance, status, recipient_count, dedupe_key, metadata
      ) values (
        v_inst, v_scope, p_event_key, v_source_type, p_source_entity_id, v_actor,
        v_title, v_body, v_cta, 'NORMAL', 'FANNED_OUT', 0, v_dedupe,
        coalesce(p_metadata, '{}'::jsonb)
      )
      returning id into v_event_id;
    exception
      when unique_violation then
        select ne.id into v_event_id
        from public.notification_events ne
        where ne.institution_id = v_inst and ne.dedupe_key = v_dedupe
        limit 1;
        if v_event_id is null then raise; end if;
    end;
  end if;

  for v_rec in select user_id, cta_path from _tmp_acad_notif_targets loop
    if v_rec.user_id is null or not public.user_id_data_class_visible(v_rec.user_id) then
      continue;
    end if;
    if v_actor_class = 'TEST' and not exists (
      select 1 from public.data_scope_memberships dsm
      where dsm.user_id = v_rec.user_id and dsm.scope_id = v_scope
    ) then
      continue;
    end if;
    if exists (
      select 1 from public.notification_preferences np
      where np.institution_id = v_inst
        and np.user_id = v_rec.user_id
        and np.category = 'OPERATIONS_ALERTS'
        and np.in_app_enabled = false
    ) then
      continue;
    end if;
    begin
      insert into public.notifications (
        institution_id, scope_id, user_id, event_id, title, body_text, cta_path, importance,
        event_type, category, priority, dedupe_key
      ) values (
        v_inst, v_scope, v_rec.user_id, v_event_id, v_title, v_body, v_rec.cta_path, 'NORMAL',
        p_event_key, 'ACADEMICS', 'NORMAL', v_dedupe || ':' || v_rec.user_id::text
      );
    exception when unique_violation then
      null;
    end;
  end loop;

  update public.notification_events
  set recipient_count = (select count(*)::int from public.notifications n where n.event_id = v_event_id)
  where id = v_event_id;

  return v_event_id;
end;
$$;

revoke all on function public.record_academic_user_notification_fanout(text, uuid, jsonb)
  from public, anon;
grant execute on function public.record_academic_user_notification_fanout(text, uuid, jsonb)
  to authenticated;

commit;

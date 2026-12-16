-- Additive, idempotent, owner-approval-gated migration for Academics cross-role notifications:
-- 1. Strict ALL-match authorization in notification_caller_can_manage_assignments (rejects mixed
--    authorized/unauthorized arrays; requires institution, active status, scope, and campus access).
-- 2. Marks publication & assessment deduplication + published-only guard in record_notification_event_fanout
--    (preserves Admissions compatibility and existing signature).
-- 3. Role-aware CTAs (Coordinators -> /academics/coordinator/...), campus-scoped recipient resolution,
--    SUPER_ADMIN/GLOBAL_SUPER_ADMIN visibility, and DOCUMENT_REQUESTED / DOCUMENT_VERIFIED / DOCUMENT_REJECTED
--    support in record_academic_user_notification_fanout.
-- NOTE: Do NOT apply to Production without explicit Project Owner approval.

begin;

-- ---------------------------------------------------------------------------
-- 1. Strict ALL-match assignment authorization for notification callers
-- ---------------------------------------------------------------------------
create or replace function public.notification_caller_can_manage_assignments(
  p_assignment_ids uuid[]
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_distinct_ids uuid[];
  v_expected integer;
  v_matched integer := 0;
begin
  if v_actor is null
     or v_inst is null
     or not coalesce(public.current_app_user_is_active(), false) then
    return false;
  end if;

  if p_assignment_ids is null or coalesce(array_length(p_assignment_ids, 1), 0) = 0 then
    return false;
  end if;

  -- Reject any array containing NULL elements.
  if exists (select 1 from unnest(p_assignment_ids) as u(id) where u.id is null) then
    return false;
  end if;

  select array_agg(distinct u.id) into v_distinct_ids
  from unnest(p_assignment_ids) as u(id);
  v_expected := coalesce(array_length(v_distinct_ids, 1), 0);
  if v_expected = 0 then
    return false;
  end if;

  if coalesce(public.is_academic_admin(), false) then
    select count(distinct fa.id) into v_matched
    from public.faculty_assignments fa
    join public.sections s on s.id = fa.section_id
    where fa.id = any(v_distinct_ids)
      and fa.institution_id = v_inst
      and fa.status = 'ACTIVE'
      and coalesce(public.operational_scope_visible(fa.scope_id), false)
      and s.campus_id is not null
      and coalesce(public.current_app_user_has_campus_access(s.campus_id), false);
    return v_matched = v_expected;
  end if;

  if coalesce(public.is_faculty_coordinator(), false) then
    select count(distinct fa.id) into v_matched
    from public.faculty_assignments fa
    join public.sections s on s.id = fa.section_id
    where fa.id = any(v_distinct_ids)
      and fa.institution_id = v_inst
      and fa.status = 'ACTIVE'
      and coalesce(public.operational_scope_visible(fa.scope_id), false)
      and s.campus_id is not null
      and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
      and coalesce(
        public.coordinator_has_scope(fa.programme_id, fa.batch_id, fa.semester_id, fa.section_id),
        false
      );
    return v_matched = v_expected;
  end if;

  -- Active assigned FACULTY: EVERY supplied assignment must belong to the caller's active faculty
  -- profile, institution, visible operational scope, and permitted campus.
  select count(distinct fa.id) into v_matched
  from public.faculty_assignments fa
  join public.faculty_profiles fp on fp.id = fa.faculty_profile_id
  join public.sections s on s.id = fa.section_id
  where fa.id = any(v_distinct_ids)
    and fa.institution_id = v_inst
    and fa.status = 'ACTIVE'
    and fp.user_id = v_actor
    and fp.institution_id = v_inst
    and fp.status = 'ACTIVE'
    and coalesce(public.operational_scope_visible(fa.scope_id), false)
    and s.campus_id is not null
    and coalesce(public.current_app_user_has_campus_access(s.campus_id), false);

  return v_matched = v_expected;
end;
$$;

revoke all on function public.notification_caller_can_manage_assignments(uuid[]) from public, anon;
grant execute on function public.notification_caller_can_manage_assignments(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Deduplicated & scope-safe record_notification_event_fanout
--    (MARKS_PUBLISHED published-only guard + event/recipient dedupe_key)
-- ---------------------------------------------------------------------------
create or replace function public.record_notification_event_fanout(
  p_event_key text,
  p_source_entity_type text,
  p_source_entity_id uuid,
  p_assignment_ids uuid[],
  p_title text,
  p_body_text text,
  p_cta_student text,
  p_cta_faculty text,
  p_importance text,
  p_template_key text,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_institution uuid;
  v_actor uuid := auth.uid();
  v_actor_class text := public.current_actor_data_class();
  v_scope uuid := public.current_actor_default_scope_id();
  v_event_id uuid;
  v_email_requested boolean := false;
  v_policy jsonb;
  v_count integer := 0;
  v_dedupe text := null;
  v_published_at timestamptz;
begin
  if v_actor is null
     or not coalesce(public.current_app_user_is_active(), false)
     or v_actor_class = 'UNKNOWN' then
    raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
  end if;

  if p_assignment_ids is null or array_length(p_assignment_ids, 1) is null then
    raise exception 'NOTIFICATION_NO_ASSIGNMENTS';
  end if;
  if not public.notification_caller_can_manage_assignments(p_assignment_ids) then
    raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
  end if;

  v_institution := public.current_app_user_institution_id();

  -- Enforce published-only guard and deterministic event/recipient deduplication for MARKS_PUBLISHED.
  if p_event_key = 'MARKS_PUBLISHED' then
    if p_source_entity_id is null then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    select a.results_published_at, a.scope_id
      into v_published_at, v_scope
    from public.academic_assessments a
    where a.id = p_source_entity_id
      and a.institution_id = v_institution
      and coalesce(public.operational_scope_visible(a.scope_id), false);
    if v_published_at is null then
      raise exception 'NOTIFICATION_SOURCE_NOT_PUBLISHED';
    end if;
    v_dedupe := 'marks-published:' || p_source_entity_id::text;
  elsif p_event_key in ('ASSESSMENT_CREATED', 'ASSESSMENT_UPDATED', 'ASSESSMENT_CANCELLED')
        and p_source_entity_id is not null then
    select coalesce(a.scope_id, v_scope)
      into v_scope
    from public.academic_assessments a
    where a.id = p_source_entity_id
      and a.institution_id = v_institution
      and coalesce(public.operational_scope_visible(a.scope_id), false);
    v_dedupe := lower(p_event_key) || ':' || p_source_entity_id::text || ':' ||
      coalesce(nullif(btrim(p_metadata ->> 'startsAt'), ''), 'v1');
  end if;

  if v_scope is null then
    v_scope := public.current_actor_default_scope_id();
  end if;

  select s.value
    into v_policy
  from public.app_settings s
  where s.institution_id = v_institution
    and s.key = 'email.events';
  v_email_requested := coalesce((v_policy ->> p_event_key)::boolean, false);

  if v_dedupe is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_institution::text || ':' || v_dedupe, 0));
    select ne.id into v_event_id
    from public.notification_events ne
    where ne.institution_id = v_institution
      and ne.dedupe_key = v_dedupe
    limit 1;
  end if;

  if v_event_id is null then
    begin
      insert into public.notification_events (
        institution_id, scope_id, event_key, source_entity_type, source_entity_id,
        actor_user_id, title, body_text, cta_path, importance,
        email_requested, metadata, status, dedupe_key
      ) values (
        v_institution, v_scope, p_event_key, p_source_entity_type, p_source_entity_id,
        v_actor, p_title, p_body_text, p_cta_student, p_importance,
        v_email_requested, coalesce(p_metadata, '{}'::jsonb), 'RECORDED', v_dedupe
      )
      returning id into v_event_id;
    exception
      when unique_violation then
        if v_dedupe is null then raise; end if;
        select ne.id into v_event_id
        from public.notification_events ne
        where ne.institution_id = v_institution
          and ne.dedupe_key = v_dedupe
        limit 1;
        if v_event_id is null then raise; end if;
    end;
  end if;

  insert into public.notifications (
    institution_id, scope_id, event_id, user_id, title, body_text, cta_path, importance,
    event_type, category, priority, dedupe_key
  )
  select
    v_institution,
    v_scope,
    v_event_id,
    r.user_id,
    p_title,
    p_body_text,
    case when r.kind = 'FACULTY' then p_cta_faculty else p_cta_student end,
    p_importance,
    p_event_key,
    'ACADEMICS',
    coalesce(nullif(p_importance, ''), 'NORMAL'),
    case when v_dedupe is not null then v_dedupe || ':' || r.user_id::text else null end
  from (
    select distinct on (user_id) user_id, to_email, kind
    from (
      select rec.user_id, rec.to_email, rec.kind
      from unnest(p_assignment_ids) as aid(id)
      join lateral public.notification_assignment_recipients(aid.id) rec on true
    ) raw
    where public.user_id_data_class_visible(raw.user_id)
      and (
        v_actor_class <> 'TEST'
        or exists (
          select 1 from public.data_scope_memberships dsm
          where dsm.user_id = raw.user_id and dsm.scope_id = v_scope
        )
      )
      and (
        p_event_key <> 'MARKS_PUBLISHED'
        or raw.kind = 'STUDENT'
      )
    order by user_id, kind
  ) r
  on conflict do nothing;

  get diagnostics v_count = row_count;

  if v_email_requested then
    insert into public.email_deliveries (
      institution_id, event_id, user_id, to_email, template_key, status,
      idempotency_key, next_attempt_at
    )
    select
      v_institution,
      v_event_id,
      r.user_id,
      r.to_email,
      p_template_key,
      'QUEUED',
      v_event_id::text || ':' || r.user_id::text || ':email:' || p_template_key,
      now()
    from (
      select distinct on (user_id) user_id, to_email, kind
      from (
        select rec.user_id, rec.to_email, rec.kind
        from unnest(p_assignment_ids) as aid(id)
        join lateral public.notification_assignment_recipients(aid.id) rec on true
      ) raw
      where public.user_id_data_class_visible(raw.user_id)
        and (
          v_actor_class <> 'TEST'
          or exists (
            select 1 from public.data_scope_memberships dsm
            where dsm.user_id = raw.user_id and dsm.scope_id = v_scope
          )
        )
        and (
          p_event_key <> 'MARKS_PUBLISHED'
          or raw.kind = 'STUDENT'
        )
      order by user_id, kind
    ) r
    where r.to_email is not null and btrim(r.to_email) <> ''
    on conflict (idempotency_key) do nothing;
  end if;

  update public.notification_events
  set
    recipient_count = (select count(*)::int from public.notifications n where n.event_id = v_event_id),
    status = 'FANNED_OUT'
  where id = v_event_id;

  return v_event_id;
end;
$$;

revoke all on function public.record_notification_event_fanout(
  text, text, uuid, uuid[], text, text, text, text, text, text, jsonb
) from public, anon;
grant execute on function public.record_notification_event_fanout(
  text, text, uuid, uuid[], text, text, text, text, text, text, jsonb
) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Role-aware CTAs, campus-scoped recipients, Super Admin inclusion,
--    and Student Document events in record_academic_user_notification_fanout
-- ---------------------------------------------------------------------------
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
  v_faculty_user uuid;
  v_student_user uuid;
  v_student_profile_id uuid;
  v_label text;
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
    'DOCUMENT_REQUESTED',
    'DOCUMENT_VERIFIED',
    'DOCUMENT_REJECTED'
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

    -- Campus-scoped Academics Admins & Super Admins -> Admin attendance route
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct u.id, '/academics/admin/attendance'
    from public.users u
    where u.institution_id = v_inst
      and u.status = 'ACTIVE'
      and public.user_id_data_class_visible(u.id)
      and (
        exists (
          select 1
          from public.user_module_roles umr
          join public.modules m on m.id = umr.module_id
          join public.roles r on r.id = umr.role_id
          where umr.user_id = u.id
            and umr.institution_id = v_inst
            and umr.status = 'ACTIVE'
            and m.code = 'ACADEMICS'
            and r.code in ('MODULE_ADMIN', 'SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
        or exists (
          select 1
          from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id
            and r.code in ('SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
      )
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = u.id
            and uca.campus_id = v_campus_id
            and uca.status = 'ACTIVE'
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code = 'GLOBAL_SUPER_ADMIN'
        )
      )
    on conflict do nothing;

    -- Campus-scoped Coordinators -> Coordinator attendance route (never Admin-only URL)
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct umr.user_id, '/academics/coordinator/attendance'
    from public.user_module_roles umr
    join public.modules m on m.id = umr.module_id
    join public.roles r on r.id = umr.role_id
    join public.users u on u.id = umr.user_id
    where umr.institution_id = v_inst
      and umr.status = 'ACTIVE'
      and u.status = 'ACTIVE'
      and m.code = 'ACADEMICS'
      and r.code = 'FACULTY_COORDINATOR'
      and public.user_id_data_class_visible(umr.user_id)
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = umr.user_id
            and uca.campus_id = v_campus_id
            and uca.status = 'ACTIVE'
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
    if not found then
      raise exception 'NOTIFICATION_SOURCE_INVALID';
    end if;
    if v_marks_status is distinct from 'SUBMITTED' then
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

    -- Campus-scoped Academics Admins & Super Admins -> /academics/admin/marks/:id
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct u.id, '/academics/admin/marks/' || p_source_entity_id::text
    from public.users u
    where u.institution_id = v_inst
      and u.status = 'ACTIVE'
      and public.user_id_data_class_visible(u.id)
      and (
        exists (
          select 1
          from public.user_module_roles umr
          join public.modules m on m.id = umr.module_id
          join public.roles r on r.id = umr.role_id
          where umr.user_id = u.id
            and umr.institution_id = v_inst
            and umr.status = 'ACTIVE'
            and m.code = 'ACADEMICS'
            and r.code in ('MODULE_ADMIN', 'SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
        or exists (
          select 1
          from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id
            and r.code in ('SUPER_ADMIN', 'GLOBAL_SUPER_ADMIN')
        )
      )
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = u.id
            and uca.campus_id = v_campus_id
            and uca.status = 'ACTIVE'
        )
        or exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = u.id and r.code = 'GLOBAL_SUPER_ADMIN'
        )
      )
    on conflict do nothing;

    -- Campus- and academic-scope-matched Coordinators -> /academics/coordinator/marks/:id
    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct umr.user_id, '/academics/coordinator/marks/' || p_source_entity_id::text
    from public.user_module_roles umr
    join public.modules m on m.id = umr.module_id
    join public.roles r on r.id = umr.role_id
    join public.users u on u.id = umr.user_id
    where umr.institution_id = v_inst
      and umr.status = 'ACTIVE'
      and u.status = 'ACTIVE'
      and m.code = 'ACADEMICS'
      and r.code = 'FACULTY_COORDINATOR'
      and public.user_id_data_class_visible(umr.user_id)
      and (
        v_campus_id is null
        or exists (
          select 1 from public.user_campus_access uca
          where uca.user_id = umr.user_id
            and uca.campus_id = v_campus_id
            and uca.status = 'ACTIVE'
        )
      )
      and exists (
        select 1 from public.coordinator_scopes cs
        where cs.user_id = umr.user_id
          and cs.institution_id = v_inst
          and cs.status = 'ACTIVE'
          and (cs.programme_id is null or cs.programme_id = v_programme_id)
          and (cs.batch_id is null or cs.batch_id = v_batch_id)
          and (cs.semester_id is null or cs.semester_id = v_semester_id)
          and (cs.section_id is null or cs.section_id = v_section_id)
      )
    on conflict do nothing;

  elsif p_event_key = 'DOCUMENT_REQUESTED' then
    v_source_type := 'ACADEMIC_DOCUMENT_REQUIREMENT';
    if not coalesce(public.is_academic_admin(), false) then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
    select r.title, r.description, r.due_at, r.campus_id, r.programme_id, r.academic_year_id,
           r.batch_id, r.semester_id, r.section_id
      into v_label, v_desc, v_due_at, v_campus_id, v_programme_id, v_academic_year_id,
           v_batch_id, v_semester_id, v_section_id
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

    insert into _tmp_acad_notif_targets (user_id, cta_path)
    select distinct sp.user_id, v_cta
    from public.student_academic_enrolments e
    join public.student_profiles sp on sp.id = e.student_profile_id
    join public.users u on u.id = sp.user_id
    join public.sections s on s.id = e.section_id
    join public.batches b on b.id = e.batch_id
    where e.institution_id = v_inst
      and e.status = 'ACTIVE'
      and sp.status = 'ACTIVE'
      and u.status = 'ACTIVE'
      and coalesce(public.operational_scope_visible(e.scope_id), false)
      and public.user_id_data_class_visible(sp.user_id)
      and (v_campus_id is null or s.campus_id = v_campus_id)
      and (v_programme_id is null or e.programme_id = v_programme_id)
      and (v_academic_year_id is null or b.academic_year_id = v_academic_year_id)
      and (v_batch_id is null or e.batch_id = v_batch_id)
      and (v_semester_id is null or e.semester_id = v_semester_id)
      and (v_section_id is null or e.section_id = v_section_id)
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

  if p_event_key in ('DOCUMENT_VERIFIED', 'DOCUMENT_REJECTED') and v_sub_version is not null then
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

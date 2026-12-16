-- =============================================================================
-- ISSM-OS — Academics notification event keys + secured user fan-out
-- Developer: NIKHILESH
-- Version: 20261215220000
-- Additive. Preserves ALL existing Admissions event keys and workflows.
-- Production-ready. Apply only with explicit owner authorization.
--
-- Security model for record_academic_user_notification_fanout(text, uuid, jsonb):
--   - Allowed Academics event keys only (never Admissions keys via this RPC).
--   - Event-specific actor authorization.
--   - Source academic row validated (institution + operational_scope_visible).
--   - Recipients derived server-side (caller cannot supply user IDs).
--   - Title / body / CTA derived server-side (no arbitrary destination links).
--   - Institution, campus, operational scope, REAL/TEST isolation enforced.
--   - Concurrent dedupe via advisory xact lock + unique (institution_id, dedupe_key).
--   - Preference: skip recipient when OPERATIONS_ALERTS.in_app_enabled = false.
-- =============================================================================

begin;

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
    'MARKS_SUBMITTED',
    'DOCUMENT_REQUESTED',
    'DOCUMENT_REJECTED',
    'DOCUMENT_VERIFIED',
    'ANNOUNCEMENT_PUBLISHED',
    'ATTENDANCE_WARNING',
    'ATTENDANCE_CORRECTION_REQUESTED',
    'ATTENDANCE_CORRECTION_DECIDED',
    'TEACHING_MATERIAL_PUBLISHED',
    'SUBJECT_FACULTY_ASSIGNED',
    'CLASS_TEACHER_ASSIGNED',
    'MENTOR_ASSIGNED',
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

comment on constraint notification_events_key_check on public.notification_events is
  'Admissions + Academics keys. Admissions workflows unchanged.';

drop function if exists public.record_academic_user_notification_fanout(
  text, text, uuid, uuid[], text, text, text, uuid, text, jsonb
);
drop function if exists public.record_academic_user_notification_fanout(text, uuid, jsonb);

create or replace function public.record_academic_user_notification_fanout(
  p_event_key text,
  p_source_entity_id uuid,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_actor_class text := coalesce(public.current_app_user_data_class(), 'UNKNOWN');
  v_actor_default uuid := public.current_app_user_default_scope_id();
  v_scope uuid;
  v_source_type text;
  v_title text;
  v_body text;
  v_cta text;
  v_event_id uuid;
  v_dedupe text;
  v_uid uuid;
  v_recipients uuid[] := array[]::uuid[];
  v_ok boolean := false;
  v_faculty_user uuid;
  v_section_id uuid;
  v_campus_id uuid;
  v_programme_id uuid;
  v_batch_id uuid;
  v_semester_id uuid;
  v_label text;
  v_reviewed_by uuid;
  v_corr_status text;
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
    'MARKS_SUBMITTED'
  ) then
    raise exception 'NOTIFICATION_EVENT_NOT_ALLOWED';
  end if;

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
    v_recipients := array[v_faculty_user];
    v_title := 'Subject teaching assignment';
    v_body := 'You have been assigned as subject faculty for a class section.';
    v_cta := '/faculty/timetable';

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
    v_recipients := array[v_faculty_user];
    v_title := 'Class teacher assignment';
    v_body := 'You have been assigned as class teacher for a section.';
    v_cta := '/faculty/class-students';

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
    v_recipients := array[v_faculty_user];
    v_title := 'House mentor assignment';
    v_body := 'You have been assigned as an academic house mentor.';
    v_cta := '/faculty/mentees';

  elsif p_event_key = 'ATTENDANCE_CORRECTION_REQUESTED' then
    v_source_type := 'ACADEMIC_ATTENDANCE_CORRECTION_REQUEST';
    select c.scope_id, c.requested_by
      into v_scope, v_faculty_user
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
    select array_agg(distinct umr.user_id)
      into v_recipients
    from public.user_module_roles umr
    join public.modules m on m.id = umr.module_id
    join public.roles r on r.id = umr.role_id
    join public.users u on u.id = umr.user_id
    where umr.institution_id = v_inst
      and umr.status = 'ACTIVE'
      and u.status = 'ACTIVE'
      and m.code = 'ACADEMICS'
      and r.code in ('ACADEMICS_ADMIN', 'FACULTY_COORDINATOR', 'MODULE_ADMIN')
      and public.user_id_data_class_visible(umr.user_id);
    v_title := 'Attendance correction requested';
    v_body := 'An attendance correction request needs review.';
    v_cta := '/academics/admin/attendance';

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
    v_recipients := array[v_faculty_user];
    v_title := 'Attendance correction decided';
    v_body := 'Your attendance correction request was ' || lower(coalesce(v_corr_status, 'updated')) || '.';
    v_cta := '/faculty/attendance';

  elsif p_event_key = 'MARKS_SUBMITTED' then
    v_source_type := 'ACADEMIC_ASSESSMENT';
    select a.scope_id, a.title, a.section_id, a.marks_submitted_by
      into v_scope, v_label, v_section_id, v_faculty_user
    from public.academic_assessments a
    where a.id = p_source_entity_id
      and a.institution_id = v_inst
      and coalesce(public.operational_scope_visible(a.scope_id), false);
    if not found then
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
    select array_agg(distinct umr.user_id)
      into v_recipients
    from public.user_module_roles umr
    join public.modules m on m.id = umr.module_id
    join public.roles r on r.id = umr.role_id
    join public.users u on u.id = umr.user_id
    where umr.institution_id = v_inst
      and umr.status = 'ACTIVE'
      and u.status = 'ACTIVE'
      and m.code = 'ACADEMICS'
      and r.code in ('ACADEMICS_ADMIN', 'FACULTY_COORDINATOR', 'MODULE_ADMIN')
      and public.user_id_data_class_visible(umr.user_id);
    v_title := 'Marks submitted for review';
    v_body := coalesce(nullif(btrim(v_label), ''), 'An assessment') || ' marks were submitted for review.';
    v_cta := '/academics/admin/marks/' || p_source_entity_id::text;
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
  if v_recipients is null or coalesce(cardinality(v_recipients), 0) = 0 then
    raise exception 'NOTIFICATION_NO_RECIPIENTS';
  end if;

  v_dedupe := lower(p_event_key) || ':' || p_source_entity_id::text;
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

  foreach v_uid in array v_recipients loop
    if v_uid is null or not public.user_id_data_class_visible(v_uid) then
      continue;
    end if;
    if v_actor_class = 'TEST' and not exists (
      select 1 from public.data_scope_memberships dsm
      where dsm.user_id = v_uid and dsm.scope_id = v_scope
    ) then
      continue;
    end if;
    if exists (
      select 1 from public.notification_preferences np
      where np.institution_id = v_inst
        and np.user_id = v_uid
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
        v_inst, v_scope, v_uid, v_event_id, v_title, v_body, v_cta, 'NORMAL',
        p_event_key, 'ACADEMICS', 'NORMAL', v_dedupe || ':' || v_uid::text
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

comment on function public.record_academic_user_notification_fanout(text, uuid, jsonb) is
  'SECURITY DEFINER. Academics-only secured fan-out. Recipients/title/CTA derived server-side. Caller cannot supply user IDs or destination links. Admissions paths untouched.';

commit;

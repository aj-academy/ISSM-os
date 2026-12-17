-- Additive, idempotent, owner-approval-gated migration adding Direct Faculty Notifications:
-- 1. Extends notification_events_key_check with 'FACULTY_DIRECT_NOTIFICATION' while preserving
--    ALL 18 Admissions/System keys and ALL 24 existing Academics keys from 20261216210000
--    (already applied in Production under ledger version 20261217044251 — do NOT reapply it).
-- 2. Adds three least-privilege SECURITY DEFINER RPCs for authenticated Academics Admin & Coordinator:
--    - public.list_authorized_direct_faculty_recipients(uuid)
--    - public.send_direct_faculty_notification(text, uuid[], text, text, text, text, uuid)
--    - public.list_sent_direct_faculty_notifications(integer)
-- NOTE: Do NOT apply to Production without explicit Project Owner (NIKHILESH) approval.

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
    'MARKS_LOCKED',
    'MARKS_CORRECTION_REQUESTED',
    'MARKS_CORRECTION_DECIDED',
    'DOCUMENT_REQUESTED',
    'DOCUMENT_SUBMITTED',
    'DOCUMENT_REJECTED',
    'DOCUMENT_VERIFIED',
    'STUDENT_ENROLLED',
    'ANNOUNCEMENT_PUBLISHED',
    'ATTENDANCE_WARNING',
    'ATTENDANCE_CORRECTION_REQUESTED',
    'ATTENDANCE_CORRECTION_DECIDED',
    'TEACHING_MATERIAL_PUBLISHED',
    'SUBJECT_FACULTY_ASSIGNED',
    'CLASS_TEACHER_ASSIGNED',
    'MENTOR_ASSIGNED',
    'FACULTY_DIRECT_NOTIFICATION',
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
-- 1. Authorized direct faculty recipient directory (server-side enforcement)
-- ---------------------------------------------------------------------------
create or replace function public.list_authorized_direct_faculty_recipients(
  p_campus_id uuid default null
)
returns table (
  faculty_profile_id uuid,
  user_id uuid,
  employee_id text,
  full_name text,
  department text,
  designation text,
  faculty_role text,
  campus_ids uuid[],
  campus_names text[]
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_actor_class text := public.current_actor_data_class();
  v_actor_scope uuid := public.current_actor_default_scope_id();
  v_is_admin boolean := coalesce(public.is_academic_admin(), false);
  v_is_gsa boolean := coalesce(public.is_global_super_admin(), false);
  v_is_coord boolean := coalesce(public.is_faculty_coordinator(), false);
begin
  if v_actor is null
     or not coalesce(public.current_app_user_is_active(), false)
     or v_inst is null
     or v_actor_class = 'UNKNOWN'
     or not (v_is_admin or v_is_coord) then
    raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
  end if;

  if p_campus_id is not null
     and not v_is_gsa
     and not coalesce(public.current_app_user_has_campus_access(p_campus_id), false) then
    raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
  end if;

  return query
  select
    fp.id as faculty_profile_id,
    fp.user_id,
    fp.employee_id,
    fp.full_name,
    fp.department,
    fp.designation,
    case
      when exists (
        select 1
        from public.user_module_roles umr
        join public.modules m on m.id = umr.module_id
        join public.roles r on r.id = umr.role_id
        where umr.user_id = fp.user_id
          and umr.institution_id = v_inst
          and umr.status = 'ACTIVE'
          and m.code = 'ACADEMICS'
          and r.code = 'FACULTY_COORDINATOR'
      ) then 'Faculty Coordinator'
      else 'Faculty'
    end as faculty_role,
    coalesce(
      (
        select array_agg(distinct c.id order by c.id)
        from public.user_campus_access uca
        join public.campuses c on c.id = uca.campus_id
        where uca.user_id = fp.user_id
          and uca.institution_id = v_inst
          and uca.status = 'ACTIVE'
          and uca.effective_from <= now()
          and (uca.effective_to is null or uca.effective_to > now())
          and c.status = 'ACTIVE'
          and (v_is_gsa or coalesce(public.current_app_user_has_campus_access(uca.campus_id), false))
          and (p_campus_id is null or uca.campus_id = p_campus_id)
      ),
      array[]::uuid[]
    ) as campus_ids,
    coalesce(
      (
        select array_agg(distinct c.name order by c.name)
        from public.user_campus_access uca
        join public.campuses c on c.id = uca.campus_id
        where uca.user_id = fp.user_id
          and uca.institution_id = v_inst
          and uca.status = 'ACTIVE'
          and uca.effective_from <= now()
          and (uca.effective_to is null or uca.effective_to > now())
          and c.status = 'ACTIVE'
          and (v_is_gsa or coalesce(public.current_app_user_has_campus_access(uca.campus_id), false))
          and (p_campus_id is null or uca.campus_id = p_campus_id)
      ),
      array[]::text[]
    ) as campus_names
  from public.faculty_profiles fp
  join public.users u on u.id = fp.user_id
  where fp.institution_id = v_inst
    and u.institution_id = v_inst
    and fp.status = 'ACTIVE'
    and u.status = 'ACTIVE'
    and public.user_id_data_class_visible(fp.user_id)
    and (
      v_actor_class <> 'TEST'
      or exists (
        select 1
        from public.data_scope_memberships dsm
        where dsm.user_id = fp.user_id
          and dsm.scope_id = v_actor_scope
      )
    )
    and (
      exists (
        select 1
        from public.user_module_roles umr
        join public.modules m on m.id = umr.module_id
        join public.roles r on r.id = umr.role_id
        where umr.user_id = fp.user_id
          and umr.institution_id = v_inst
          and umr.status = 'ACTIVE'
          and m.code = 'ACADEMICS'
          and r.code in ('FACULTY', 'FACULTY_COORDINATOR')
      )
      or exists (
        select 1
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = fp.user_id
          and r.code in ('FACULTY', 'FACULTY_COORDINATOR')
      )
    )
    and (
      (
        v_is_gsa
        and (
          p_campus_id is null
          or exists (
            select 1
            from public.user_campus_access uca
            where uca.user_id = fp.user_id
              and uca.institution_id = v_inst
              and uca.status = 'ACTIVE'
              and uca.effective_from <= now()
              and (uca.effective_to is null or uca.effective_to > now())
              and uca.campus_id = p_campus_id
          )
        )
      )
      or (
        not v_is_gsa
        and exists (
          select 1
          from public.user_campus_access uca
          where uca.user_id = fp.user_id
            and uca.institution_id = v_inst
            and uca.status = 'ACTIVE'
            and uca.effective_from <= now()
            and (uca.effective_to is null or uca.effective_to > now())
            and coalesce(public.current_app_user_has_campus_access(uca.campus_id), false)
            and (p_campus_id is null or uca.campus_id = p_campus_id)
        )
      )
    )
    and (
      v_is_admin
      or (
        v_is_coord
        and (
          exists (
            select 1
            from public.faculty_assignments fa
            join public.sections s on s.id = fa.section_id
            where fa.faculty_profile_id = fp.id
              and fa.institution_id = v_inst
              and fa.status = 'ACTIVE'
              and coalesce(public.operational_scope_visible(fa.scope_id), false)
              and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
              and (p_campus_id is null or s.campus_id = p_campus_id)
              and coalesce(public.coordinator_has_scope(fa.programme_id, fa.batch_id, fa.semester_id, fa.section_id), false)
          )
          or exists (
            select 1
            from public.section_class_teacher_assignments cta
            join public.sections s on s.id = cta.section_id
            join public.batches b on b.id = s.batch_id
            where cta.faculty_user_id = fp.user_id
              and cta.institution_id = v_inst
              and cta.status = 'ACTIVE'
              and coalesce(public.operational_scope_visible(cta.scope_id), false)
              and coalesce(public.current_app_user_has_campus_access(s.campus_id), false)
              and (p_campus_id is null or s.campus_id = p_campus_id)
              and coalesce(public.coordinator_has_scope(b.programme_id, s.batch_id, s.semester_id, s.id), false)
          )
        )
      )
    )
  order by fp.full_name asc, fp.employee_id asc
  limit 500;
end;
$$;

revoke all on function public.list_authorized_direct_faculty_recipients(uuid)
  from public, anon;
grant execute on function public.list_authorized_direct_faculty_recipients(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Send Direct Faculty Notification (server-side validation + idempotency)
-- ---------------------------------------------------------------------------
create or replace function public.send_direct_faculty_notification(
  p_selection_mode text,
  p_faculty_profile_ids uuid[],
  p_title text,
  p_body_text text,
  p_cta_path text default null,
  p_idempotency_key text default null,
  p_campus_id uuid default null
)
returns table (
  event_id uuid,
  recipient_count integer,
  deduplicated boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_actor_class text := public.current_actor_data_class();
  v_scope uuid := public.current_actor_default_scope_id();
  v_is_admin boolean := coalesce(public.is_academic_admin(), false);
  v_is_coord boolean := coalesce(public.is_faculty_coordinator(), false);
  v_mode text := upper(btrim(coalesce(p_selection_mode, '')));
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body_text, ''));
  v_cta text := nullif(btrim(coalesce(p_cta_path, '')), '');
  v_idem text := btrim(coalesce(p_idempotency_key, ''));
  v_dedupe text;
  v_event_id uuid;
  v_existing_count integer;
  v_requested_count integer := 0;
  v_authorized_count integer := 0;
  v_delivered_count integer := 0;
  v_rec record;
begin
  if v_actor is null
     or not coalesce(public.current_app_user_is_active(), false)
     or v_inst is null
     or v_actor_class = 'UNKNOWN'
     or not (v_is_admin or v_is_coord) then
    raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
  end if;

  if v_scope is null or not coalesce(public.operational_scope_visible(v_scope), false) then
    raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
  end if;

  if v_mode not in ('ALL', 'SELECTED') then
    raise exception 'NOTIFICATION_VALIDATION';
  end if;

  if char_length(v_idem) < 16 or char_length(v_idem) > 64 or v_idem !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'NOTIFICATION_VALIDATION';
  end if;

  if char_length(v_title) < 3 or char_length(v_title) > 140 then
    raise exception 'NOTIFICATION_VALIDATION';
  end if;

  if char_length(v_body) < 5 or char_length(v_body) > 1000 then
    raise exception 'NOTIFICATION_VALIDATION';
  end if;

  if v_title ~* '(<|>|javascript:|data:text/html)'
     or v_body ~* '(<|>|javascript:|data:text/html)' then
    raise exception 'NOTIFICATION_VALIDATION';
  end if;

  if v_cta is null then
    v_cta := '/academics/faculty/notifications';
  else
    if v_cta !~ '^/academics/faculty(/[a-z0-9-]+)*$'
       or v_cta like '%..%'
       or v_cta like '%//%'
       or v_cta like '%\%' then
      raise exception 'NOTIFICATION_VALIDATION';
    end if;
  end if;

  v_dedupe := 'faculty_direct:' || v_actor::text || ':' || v_idem;

  perform pg_advisory_xact_lock(hashtextextended(v_inst::text || ':' || v_dedupe, 0));

  select ne.id, ne.recipient_count
    into v_event_id, v_existing_count
  from public.notification_events ne
  where ne.institution_id = v_inst
    and ne.dedupe_key = v_dedupe
  limit 1;

  if v_event_id is not null then
    return query select v_event_id, coalesce(v_existing_count, 0), true;
    return;
  end if;

  create temporary table if not exists _tmp_direct_faculty_auth (
    faculty_profile_id uuid primary key,
    user_id uuid not null
  ) on commit drop;
  truncate table _tmp_direct_faculty_auth;

  insert into _tmp_direct_faculty_auth (faculty_profile_id, user_id)
  select r.faculty_profile_id, r.user_id
  from public.list_authorized_direct_faculty_recipients(p_campus_id) r
  on conflict do nothing;

  create temporary table if not exists _tmp_direct_faculty_targets (
    faculty_profile_id uuid primary key,
    user_id uuid not null
  ) on commit drop;
  truncate table _tmp_direct_faculty_targets;

  if v_mode = 'SELECTED' then
    if p_faculty_profile_ids is null or coalesce(array_length(p_faculty_profile_ids, 1), 0) = 0 then
      raise exception 'NOTIFICATION_VALIDATION';
    end if;

    select count(distinct x)
      into v_requested_count
    from unnest(p_faculty_profile_ids) as x
    where x is not null;

    if v_requested_count = 0 then
      raise exception 'NOTIFICATION_VALIDATION';
    end if;

    insert into _tmp_direct_faculty_targets (faculty_profile_id, user_id)
    select a.faculty_profile_id, a.user_id
    from _tmp_direct_faculty_auth a
    where a.faculty_profile_id = any (p_faculty_profile_ids)
    on conflict do nothing;

    select count(*) into v_authorized_count from _tmp_direct_faculty_targets;

    -- Fail closed if ANY requested faculty member is not in the caller's authorized set
    if v_authorized_count <> v_requested_count then
      raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
    end if;
  else
    insert into _tmp_direct_faculty_targets (faculty_profile_id, user_id)
    select a.faculty_profile_id, a.user_id
    from _tmp_direct_faculty_auth a
    on conflict do nothing;

    select count(*) into v_authorized_count from _tmp_direct_faculty_targets;
  end if;

  if v_authorized_count = 0 then
    raise exception 'NOTIFICATION_NO_RECIPIENTS';
  end if;

  begin
    insert into public.notification_events (
      institution_id, scope_id, event_key, source_entity_type, source_entity_id, actor_user_id,
      title, body_text, cta_path, importance, status, recipient_count, dedupe_key, metadata
    ) values (
      v_inst,
      v_scope,
      'FACULTY_DIRECT_NOTIFICATION',
      'DIRECT_FACULTY_NOTIFICATION',
      gen_random_uuid(),
      v_actor,
      v_title,
      v_body,
      v_cta,
      'NORMAL',
      'FANNED_OUT',
      0,
      v_dedupe,
      jsonb_build_object(
        'selectionMode', v_mode,
        'campusId', p_campus_id,
        'requestedCount', v_authorized_count
      )
    )
    returning id into v_event_id;
  exception
    when unique_violation then
      select ne.id, ne.recipient_count
        into v_event_id, v_existing_count
      from public.notification_events ne
      where ne.institution_id = v_inst
        and ne.dedupe_key = v_dedupe
      limit 1;
      if v_event_id is not null then
        return query select v_event_id, coalesce(v_existing_count, 0), true;
        return;
      end if;
      raise;
  end;

  for v_rec in select user_id from _tmp_direct_faculty_targets loop
    if v_rec.user_id is null or not public.user_id_data_class_visible(v_rec.user_id) then
      continue;
    end if;
    if v_actor_class = 'TEST' and not exists (
      select 1 from public.data_scope_memberships dsm
      where dsm.user_id = v_rec.user_id and dsm.scope_id = v_scope
    ) then
      continue;
    end if;
    begin
      insert into public.notifications (
        institution_id, scope_id, user_id, event_id, title, body_text, cta_path, importance,
        event_type, category, priority, dedupe_key
      ) values (
        v_inst, v_scope, v_rec.user_id, v_event_id, v_title, v_body, v_cta, 'NORMAL',
        'FACULTY_DIRECT_NOTIFICATION', 'ACADEMICS', 'NORMAL', v_dedupe || ':' || v_rec.user_id::text
      );
    exception when unique_violation then
      null;
    end;
  end loop;

  select count(*)::int
    into v_delivered_count
  from public.notifications n
  where n.event_id = v_event_id;

  update public.notification_events
  set recipient_count = v_delivered_count
  where id = v_event_id;

  return query select v_event_id, v_delivered_count, false;
end;
$$;

revoke all on function public.send_direct_faculty_notification(text, uuid[], text, text, text, text, uuid)
  from public, anon;
grant execute on function public.send_direct_faculty_notification(text, uuid[], text, text, text, text, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Sent Direct Faculty Notification History (recipient count + delivery/read status)
-- ---------------------------------------------------------------------------
create or replace function public.list_sent_direct_faculty_notifications(
  p_limit integer default 25
)
returns table (
  event_id uuid,
  title text,
  body_text text,
  cta_path text,
  created_at timestamptz,
  sender_user_id uuid,
  sender_name text,
  selection_mode text,
  recipient_count integer,
  delivered_count integer,
  read_count integer,
  unread_count integer,
  recipients jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_actor_class text := public.current_actor_data_class();
  v_is_admin boolean := coalesce(public.is_academic_admin(), false);
  v_is_gsa boolean := coalesce(public.is_global_super_admin(), false);
  v_is_coord boolean := coalesce(public.is_faculty_coordinator(), false);
  v_limit integer := greatest(1, least(coalesce(p_limit, 25), 100));
begin
  if v_actor is null
     or not coalesce(public.current_app_user_is_active(), false)
     or v_inst is null
     or v_actor_class = 'UNKNOWN'
     or not (v_is_admin or v_is_coord) then
    raise exception 'NOTIFICATION_FORBIDDEN' using errcode = '42501';
  end if;

  return query
  select
    ne.id as event_id,
    ne.title,
    ne.body_text,
    ne.cta_path,
    ne.created_at,
    ne.actor_user_id as sender_user_id,
    coalesce(sender.full_name, 'Staff') as sender_name,
    coalesce(ne.metadata ->> 'selectionMode', 'SELECTED') as selection_mode,
    ne.recipient_count,
    (select count(*)::int from public.notifications n where n.event_id = ne.id) as delivered_count,
    (select count(*)::int from public.notifications n where n.event_id = ne.id and n.read_at is not null) as read_count,
    (select count(*)::int from public.notifications n where n.event_id = ne.id and n.read_at is null) as unread_count,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'userId', n.user_id,
            'facultyProfileId', fp.id,
            'fullName', coalesce(fp.full_name, ru.full_name, 'Faculty'),
            'employeeId', coalesce(fp.employee_id, ''),
            'campusNames', coalesce(
              (
                select array_agg(distinct c.name order by c.name)
                from public.user_campus_access uca
                join public.campuses c on c.id = uca.campus_id
                where uca.user_id = n.user_id
                  and uca.institution_id = v_inst
                  and uca.status = 'ACTIVE'
                  and uca.effective_from <= now()
                  and (uca.effective_to is null or uca.effective_to > now())
                  and c.status = 'ACTIVE'
              ),
              array[]::text[]
            ),
            'deliveredAt', n.created_at,
            'readAt', n.read_at
          )
          order by coalesce(fp.full_name, ru.full_name, '') asc
        )
        from public.notifications n
        left join public.faculty_profiles fp
          on fp.user_id = n.user_id and fp.institution_id = v_inst
        left join public.users ru on ru.id = n.user_id
        where n.event_id = ne.id
      ),
      '[]'::jsonb
    ) as recipients
  from public.notification_events ne
  left join public.users sender on sender.id = ne.actor_user_id
  where ne.institution_id = v_inst
    and ne.event_key = 'FACULTY_DIRECT_NOTIFICATION'
    and coalesce(public.operational_scope_visible(ne.scope_id), false)
    and (
      v_is_gsa
      or (
        v_is_admin
        and (
          ne.actor_user_id = v_actor
          or exists (
            select 1
            from public.notifications n
            join public.user_campus_access uca on uca.user_id = n.user_id
            where n.event_id = ne.id
              and uca.institution_id = v_inst
              and uca.status = 'ACTIVE'
              and coalesce(public.current_app_user_has_campus_access(uca.campus_id), false)
          )
        )
      )
      or (
        v_is_coord
        and ne.actor_user_id = v_actor
      )
    )
  order by ne.created_at desc
  limit v_limit;
end;
$$;

revoke all on function public.list_sent_direct_faculty_notifications(integer)
  from public, anon;
grant execute on function public.list_sent_direct_faculty_notifications(integer)
  to authenticated;

commit;

-- ISSM College OS
-- Admissions: Post-Handover Cancellation Workflow.
-- Additive replacement of cancel_admission_confirmation.
--
-- When handover is NOT COMPLETED: soft-cancel admission only (unchanged).
-- When handover IS COMPLETED: require acknowledgment + academic impact decision,
-- cancel admission, CLOSE linked ACTIVE student_academic_enrolments (existing status),
-- preserve users / student_profiles / handover / academic history. No DELETEs.
--
-- Does NOT invent WITHDRAWN/CANCELLED enrolment statuses.
-- Does NOT rewrite Placement; eligibility already requires ACTIVE enrolment.
-- Does NOT address auth-invite orphans, ISSM-REG ownership, lead FKs, etc.

-- ---------------------------------------------------------------------------
-- cancel_admission_confirmation — post-handover aware
-- ---------------------------------------------------------------------------
drop function if exists public.cancel_admission_confirmation(uuid, text);

create or replace function public.cancel_admission_confirmation(
  p_confirmation_id uuid,
  p_reason text,
  p_acknowledge_academic_impact boolean default false,
  p_academic_impact text default null
)
returns public.admission_confirmations
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_confirmations%rowtype;
  v_row public.admission_confirmations%rowtype;
  v_handover public.admission_student_handovers%rowtype;
  v_enrol public.student_academic_enrolments%rowtype;
  v_enrol_id uuid;
  v_enrol_before_status text;
  v_enrol_after_status text;
  v_post_handover boolean := false;
  v_impact text := nullif(btrim(coalesce(p_academic_impact, '')), '');
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_admissions_confirmation_manager() then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;
  if length(v_reason) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: cancellation reason is required';
  end if;

  select * into v_before
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: confirmation was not found';
  end if;

  -- Idempotent: already cancelled
  if v_before.status = 'CANCELLED' then
    return v_before;
  end if;
  if v_before.status <> 'CONFIRMED' then
    raise exception 'ADMISSIONS_VALIDATION: only CONFIRMED admissions can be cancelled';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst
  for update;

  v_post_handover := found and v_handover.status = 'COMPLETED';

  if v_post_handover then
    if coalesce(p_acknowledge_academic_impact, false) is not true then
      raise exception
        'ADMISSIONS_VALIDATION: POST_HANDOVER_ACK_REQUIRED: this admission has been handed over; acknowledge academic impact to cancel';
    end if;
    if v_impact is distinct from 'CLOSE_ACTIVE_ENROLMENT' then
      raise exception
        'ADMISSIONS_VALIDATION: academic impact must be CLOSE_ACTIVE_ENROLMENT for post-handover cancellation';
    end if;

    -- Prefer ACTIVE row linked by handover; else any ACTIVE enrolment for the student.
    if v_handover.academic_enrollment_id is not null then
      select * into v_enrol
      from public.student_academic_enrolments
      where id = v_handover.academic_enrollment_id
        and institution_id = v_inst
        and status = 'ACTIVE'
      for update;
    end if;

    if v_enrol.id is null and v_handover.student_profile_id is not null then
      select * into v_enrol
      from public.student_academic_enrolments
      where student_profile_id = v_handover.student_profile_id
        and institution_id = v_inst
        and status = 'ACTIVE'
      for update;
    end if;

    -- If nothing ACTIVE, keep the linked enrolment row for audit (already CLOSED).
    if v_enrol.id is null and v_handover.academic_enrollment_id is not null then
      select * into v_enrol
      from public.student_academic_enrolments
      where id = v_handover.academic_enrollment_id
        and institution_id = v_inst;
    end if;

    if v_enrol.id is not null then
      v_enrol_id := v_enrol.id;
      v_enrol_before_status := v_enrol.status;
      if v_enrol.status = 'ACTIVE' then
        update public.student_academic_enrolments
        set status = 'CLOSED',
            effective_to = greatest(effective_from, current_date),
            change_reason = left(
              'Post-handover admission cancellation: ' || v_reason,
              2000
            ),
            closed_by = auth.uid()
        where id = v_enrol_id
          and institution_id = v_inst
          and status = 'ACTIVE'
        returning * into v_enrol;
      end if;
      if v_enrol.id is null or v_enrol.status is null then
        select * into v_enrol
        from public.student_academic_enrolments
        where id = v_enrol_id
          and institution_id = v_inst;
      end if;
      v_enrol_after_status := v_enrol.status;
    else
      v_enrol_before_status := null;
      v_enrol_after_status := null;
    end if;
  elsif v_impact is not null and v_impact is distinct from 'NONE' then
    raise exception
      'ADMISSIONS_VALIDATION: academic impact applies only after completed student handover';
  end if;

  update public.admission_confirmations
  set status = 'CANCELLED',
      cancelled_at = now(),
      cancelled_by = auth.uid(),
      cancellation_reason = v_reason,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_confirmation_id
    and institution_id = v_inst
  returning * into v_row;

  insert into public.admission_confirmation_events (
    institution_id, confirmation_id, event_type, reason, remarks, performed_by
  ) values (
    v_inst,
    v_row.id,
    'ADMISSION_CANCELLED',
    v_reason,
    case
      when v_post_handover then
        format(
          'post_handover=true; academic_impact=%s; enrolment_id=%s; enrolment %s→%s',
          coalesce(v_impact, 'CLOSE_ACTIVE_ENROLMENT'),
          coalesce(v_enrol.id::text, 'none'),
          coalesce(v_enrol_before_status, 'none'),
          coalesce(v_enrol_after_status, 'none')
        )
      else 'post_handover=false'
    end,
    auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'ADMISSION_CANCELLED',
    'ADMISSION_CONFIRMATION',
    v_row.id,
    jsonb_build_object('id', v_before.id, 'status', v_before.status),
    jsonb_build_object(
      'id', v_row.id,
      'status', v_row.status,
      'post_handover', v_post_handover,
      'academic_impact', v_impact
    )
  );

  if v_post_handover then
    insert into public.admission_confirmation_events (
      institution_id, confirmation_id, event_type, reason, remarks, performed_by
    ) values (
      v_inst,
      v_row.id,
      'POST_HANDOVER_CANCELLATION',
      v_reason,
      format(
        'student_profile_id=%s; user_id=%s; handover_id=%s; enrolment_id=%s; impact=%s; enrolment %s→%s',
        coalesce(v_handover.student_profile_id::text, 'none'),
        coalesce(v_handover.user_id::text, 'none'),
        v_handover.id::text,
        coalesce(v_enrol.id::text, 'none'),
        coalesce(v_impact, 'CLOSE_ACTIVE_ENROLMENT'),
        coalesce(v_enrol_before_status, 'none'),
        coalesce(v_enrol_after_status, 'none')
      ),
      auth.uid()
    );

    perform public.admissions_crm_write_required_audit(
      'POST_HANDOVER_CANCELLATION',
      'ADMISSION_CONFIRMATION',
      v_row.id,
      jsonb_build_object(
        'confirmation_status', v_before.status,
        'handover_id', v_handover.id,
        'handover_status', v_handover.status,
        'student_profile_id', v_handover.student_profile_id,
        'user_id', v_handover.user_id,
        'enrolment_id', v_enrol.id,
        'enrolment_status', v_enrol_before_status
      ),
      jsonb_build_object(
        'confirmation_status', v_row.status,
        'handover_id', v_handover.id,
        'handover_status', v_handover.status,
        'student_profile_id', v_handover.student_profile_id,
        'user_id', v_handover.user_id,
        'enrolment_id', v_enrol.id,
        'enrolment_status', v_enrol_after_status,
        'academic_impact', v_impact,
        'cancelled_at', v_row.cancelled_at
      )
    );

    if v_handover.id is not null then
      insert into public.admission_student_handover_events (
        institution_id, handover_id, event_type, reason, remarks, performed_by
      ) values (
        v_inst,
        v_handover.id,
        'ACADEMIC_ENROLLMENT_CLOSED',
        v_reason,
        format(
          'enrolment_id=%s; %s→%s; via post-handover admission cancellation',
          coalesce(v_enrol.id::text, 'none'),
          coalesce(v_enrol_before_status, 'none'),
          coalesce(v_enrol_after_status, 'none')
        ),
        auth.uid()
      );
    end if;

    if v_enrol.id is not null
       and v_enrol_before_status = 'ACTIVE'
       and v_enrol_after_status = 'CLOSED' then
      perform public.admissions_crm_write_required_audit(
        'ENROLMENT_CLOSED',
        'STUDENT_ACADEMIC_ENROLMENT',
        v_enrol.id,
        jsonb_build_object(
          'id', v_enrol.id,
          'status', 'ACTIVE',
          'student_profile_id', v_enrol.student_profile_id
        ),
        jsonb_build_object(
          'id', v_enrol.id,
          'status', 'CLOSED',
          'effective_to', v_enrol.effective_to,
          'closed_by', auth.uid(),
          'source', 'POST_HANDOVER_ADMISSION_CANCELLATION',
          'confirmation_id', v_row.id
        )
      );
    end if;
  end if;

  return v_row;
end;
$$;

revoke all on function public.cancel_admission_confirmation(uuid, text, boolean, text)
  from public, anon;
grant execute on function public.cancel_admission_confirmation(uuid, text, boolean, text)
  to authenticated;

comment on function public.cancel_admission_confirmation(uuid, text, boolean, text) is
  'SECURITY DEFINER. Soft-cancels CONFIRMED admissions. After COMPLETED handover, requires acknowledge + CLOSE_ACTIVE_ENROLMENT; closes ACTIVE enrolment; preserves user/student/handover. Idempotent.';

-- ---------------------------------------------------------------------------
-- Narrow read helper for post-handover cancellation UI (no Academics write bypass)
-- ---------------------------------------------------------------------------
create or replace function public.get_admission_cancellation_context(
  p_confirmation_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_conf public.admission_confirmations%rowtype;
  v_handover public.admission_student_handovers%rowtype;
  v_enrol public.student_academic_enrolments%rowtype;
  v_student public.student_profiles%rowtype;
  v_has_handover boolean := false;
begin
  if not (
    public.is_admissions_confirmation_manager()
    or public.is_admissions_confirmation_reader()
  ) then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_conf
  from public.admission_confirmations
  where id = p_confirmation_id
    and institution_id = v_inst;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: confirmation was not found';
  end if;

  select * into v_handover
  from public.admission_student_handovers
  where admission_confirmation_id = p_confirmation_id
    and institution_id = v_inst;
  v_has_handover := found;

  if v_has_handover and v_handover.academic_enrollment_id is not null then
    select * into v_enrol
    from public.student_academic_enrolments
    where id = v_handover.academic_enrollment_id
      and institution_id = v_inst;
  end if;

  if v_has_handover
     and v_enrol.id is null
     and v_handover.student_profile_id is not null then
    select * into v_enrol
    from public.student_academic_enrolments
    where student_profile_id = v_handover.student_profile_id
      and institution_id = v_inst
      and status = 'ACTIVE'
    limit 1;
  end if;

  if v_has_handover and v_handover.student_profile_id is not null then
    select * into v_student
    from public.student_profiles
    where id = v_handover.student_profile_id
      and institution_id = v_inst;
  end if;

  return jsonb_build_object(
    'confirmation_id', v_conf.id,
    'confirmation_status', v_conf.status,
    'handover_completed', coalesce(v_has_handover and v_handover.status = 'COMPLETED', false),
    'handover_id', v_handover.id,
    'handover_status', v_handover.status,
    'user_id', v_handover.user_id,
    'student_profile_id', v_handover.student_profile_id,
    'academic_enrollment_id', coalesce(v_enrol.id, v_handover.academic_enrollment_id),
    'academic_enrollment_status', v_enrol.status,
    'student_register_number', v_student.register_number,
    'student_full_name', v_student.full_name
  );
end;
$$;

revoke all on function public.get_admission_cancellation_context(uuid) from public, anon;
grant execute on function public.get_admission_cancellation_context(uuid) to authenticated;

comment on function public.get_admission_cancellation_context(uuid) is
  'SECURITY DEFINER. Narrow read for post-handover cancellation UI. Does not grant generic Academics access.';

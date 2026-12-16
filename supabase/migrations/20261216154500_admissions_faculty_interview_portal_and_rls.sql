-- =============================================================================
-- ISSM-OS — Approved Admission Journey Refinement (Stage 4: Faculty Interview Portal
-- & Server-Side Participant Email Resolution)
--
-- 1. Allows assigned pure-FACULTY panelists (without Admissions module membership)
--    to SELECT their assigned admission_interview_rounds and admission_interview_criteria.
-- 2. Adds scoped SECURITY DEFINER RPC get_faculty_interview_dossier(p_interview_id)
--    returning applicant details, authorized official MET summary, dynamic criteria,
--    and the faculty member's own draft/submitted evaluation.
-- 3. Adds server-only RPC admissions_resolve_interview_participant_emails(p_interview_id)
--    (service_role only) to fix the faculty invitation email gap and support
--    scheduling, rescheduling, and cancellation notifications for student, faculty,
--    and assigned counsellor.
-- 4. Note: Final evaluation criteria are NEVER hard-coded; they are driven dynamically
--    from admission_interview_criteria once approved by the owner.
-- =============================================================================

-- Allow assigned panelists (including pure FACULTY) to read their assigned round & criteria
drop policy if exists admission_interview_rounds_select_assigned_panel
  on public.admission_interview_rounds;
create policy admission_interview_rounds_select_assigned_panel
  on public.admission_interview_rounds for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.admission_interviews i
      join public.admission_interview_panel_assignments pa
        on pa.interview_id = i.id
       and pa.institution_id = i.institution_id
      where i.interview_round_id = admission_interview_rounds.id
        and i.institution_id = admission_interview_rounds.institution_id
        and pa.user_id = auth.uid()
        and pa.status = 'ACTIVE'
    )
  );

drop policy if exists admission_interview_criteria_select_assigned_panel
  on public.admission_interview_criteria;
create policy admission_interview_criteria_select_assigned_panel
  on public.admission_interview_criteria for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and exists (
      select 1
      from public.admission_interviews i
      join public.admission_interview_panel_assignments pa
        on pa.interview_id = i.id
       and pa.institution_id = i.institution_id
      where i.interview_round_id = admission_interview_criteria.interview_round_id
        and i.institution_id = admission_interview_criteria.institution_id
        and pa.user_id = auth.uid()
        and pa.status = 'ACTIVE'
    )
  );

-- ---------------------------------------------------------------------------
-- Scoped Faculty Interview Dossier RPC (assigned active panelist only)
-- ---------------------------------------------------------------------------
create or replace function public.get_faculty_interview_dossier(p_interview_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_uid uuid := auth.uid();
  v_panel public.admission_interview_panel_assignments%rowtype;
  v_interview public.admission_interviews%rowtype;
  v_round public.admission_interview_rounds%rowtype;
  v_app public.admission_applications%rowtype;
  v_applicant public.admission_applicants%rowtype;
  v_offering_name text;
  v_met jsonb;
  v_criteria jsonb;
  v_eval public.admission_interview_evaluations%rowtype;
  v_scores jsonb;
begin
  if v_uid is null or v_inst is null then
    raise exception 'ADMISSIONS_FORBIDDEN: authentication required';
  end if;

  select * into v_panel
  from public.admission_interview_panel_assignments pa
  where pa.interview_id = p_interview_id
    and pa.institution_id = v_inst
    and pa.user_id = v_uid
    and pa.status = 'ACTIVE';

  if not found then
    raise exception 'ADMISSIONS_FORBIDDEN: you are not assigned to this interview';
  end if;

  select * into v_interview
  from public.admission_interviews
  where id = p_interview_id
    and institution_id = v_inst;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: interview was not found';
  end if;

  select * into v_round
  from public.admission_interview_rounds
  where id = v_interview.interview_round_id
    and institution_id = v_inst;

  select * into v_app
  from public.admission_applications
  where id = v_interview.application_id
    and institution_id = v_inst;

  select * into v_applicant
  from public.admission_applicants
  where id = v_app.applicant_id
    and institution_id = v_inst;

  select p.name into v_offering_name
  from public.admission_program_offerings o
  join public.programmes p
    on p.id = o.programme_id
   and p.institution_id = o.institution_id
  where o.id = v_app.admission_program_offering_id
    and o.institution_id = v_inst;

  -- Authorized official MET result only (never unverified scores or raw monitoring stills)
  select jsonb_build_object(
    'attemptId', a.id,
    'testTitle', t.title,
    'status', a.status,
    'score', a.score,
    'maxScore', a.max_score,
    'percentage', a.percentage,
    'result', a.result,
    'submittedAt', a.submitted_at,
    'malpracticeStatus', coalesce(a.malpractice_status, 'NONE')
  )
  into v_met
  from public.admission_met_attempts a
  join public.admission_met_tests t on t.id = a.met_test_id
  where a.application_id = v_app.id
    and a.institution_id = v_inst
    and a.status = 'SUBMITTED'
    and a.score is not null
  order by a.submitted_at desc nulls last
  limit 1;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'code', c.code,
        'name', c.name,
        'description', c.description,
        'maximumScore', c.maximum_score,
        'displayOrder', c.display_order,
        'isRequired', c.is_required
      )
      order by c.display_order asc, c.created_at asc
    ),
    '[]'::jsonb
  )
  into v_criteria
  from public.admission_interview_criteria c
  where c.interview_round_id = v_interview.interview_round_id
    and c.institution_id = v_inst
    and c.status = 'ACTIVE';

  select * into v_eval
  from public.admission_interview_evaluations e
  where e.interview_id = v_interview.id
    and e.panel_assignment_id = v_panel.id
    and e.institution_id = v_inst;

  if found then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'criterionId', s.criterion_id,
          'score', s.score,
          'remarks', s.remarks
        )
      ),
      '[]'::jsonb
    )
    into v_scores
    from public.admission_interview_evaluation_scores s
    where s.evaluation_id = v_eval.id
      and s.institution_id = v_inst;
  else
    v_scores := '[]'::jsonb;
  end if;

  return jsonb_build_object(
    'panelAssignmentId', v_panel.id,
    'interview', jsonb_build_object(
      'id', v_interview.id,
      'scheduledAt', v_interview.scheduled_at,
      'durationMinutes', v_interview.duration_minutes,
      'mode', v_interview.mode,
      'venue', v_interview.venue,
      'meetingLink', v_interview.meeting_link,
      'status', v_interview.status,
      'roundName', v_round.name,
      'roundInstructions', v_round.instructions
    ),
    'applicant', jsonb_build_object(
      'applicationId', v_app.id,
      'applicationNumber', v_app.application_number,
      'fullName', btrim(concat_ws(' ', v_applicant.first_name, nullif(v_applicant.middle_name, ''), v_applicant.last_name)),
      'programmeName', coalesce(v_offering_name, '')
    ),
    'authorizedMetSummary', v_met,
    'criteria', v_criteria,
    'evaluation', case
      when v_eval.id is not null then jsonb_build_object(
        'id', v_eval.id,
        'status', v_eval.status,
        'totalScore', v_eval.total_score,
        'recommendation', v_eval.recommendation,
        'remarks', v_eval.remarks,
        'submittedAt', v_eval.submitted_at,
        'scores', v_scores
      )
      else null
    end
  );
end;
$$;

revoke all on function public.get_faculty_interview_dossier(uuid) from public, anon;
grant execute on function public.get_faculty_interview_dossier(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Server-only participant email resolution (fixes faculty invitation email gap)
-- ---------------------------------------------------------------------------
create or replace function public.admissions_resolve_interview_participant_emails(
  p_interview_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_interview public.admission_interviews%rowtype;
  v_app public.admission_applications%rowtype;
  v_applicant_email text;
  v_applicant_name text;
  v_counsellor jsonb;
  v_panel jsonb;
begin
  select * into v_interview
  from public.admission_interviews
  where id = p_interview_id;

  if not found then
    return null;
  end if;

  select * into v_app
  from public.admission_applications
  where id = v_interview.application_id
    and institution_id = v_interview.institution_id;

  select
    nullif(btrim(ap.email), ''),
    btrim(concat_ws(' ', ap.first_name, nullif(ap.middle_name, ''), ap.last_name))
  into v_applicant_email, v_applicant_name
  from public.admission_applicants ap
  where ap.id = v_app.applicant_id
    and ap.institution_id = v_interview.institution_id;

  if v_app.assigned_to_user_id is not null then
    select jsonb_build_object(
      'userId', u.id,
      'fullName', coalesce(nullif(btrim(u.full_name), ''), u.email),
      'email', nullif(btrim(u.email), '')
    )
    into v_counsellor
    from public.users u
    where u.id = v_app.assigned_to_user_id
      and u.institution_id = v_interview.institution_id
      and nullif(btrim(u.email), '') is not null;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'userId', u.id,
        'fullName', coalesce(nullif(btrim(u.full_name), ''), u.email),
        'email', nullif(btrim(u.email), ''),
        'isFaculty', exists (
          select 1 from public.faculty_profiles fp
          where fp.user_id = u.id and fp.institution_id = v_interview.institution_id
        )
      )
    ),
    '[]'::jsonb
  )
  into v_panel
  from public.admission_interview_panel_assignments pa
  join public.users u
    on u.id = pa.user_id
   and u.institution_id = pa.institution_id
  where pa.interview_id = v_interview.id
    and pa.institution_id = v_interview.institution_id
    and pa.status = 'ACTIVE'
    and nullif(btrim(u.email), '') is not null;

  return jsonb_build_object(
    'institutionId', v_interview.institution_id,
    'applicationId', v_app.id,
    'interviewId', v_interview.id,
    'scheduledAt', v_interview.scheduled_at,
    'status', v_interview.status,
    'applicant', case
      when v_applicant_email is not null then jsonb_build_object(
        'fullName', v_applicant_name,
        'email', v_applicant_email
      )
      else null
    end,
    'counsellor', v_counsellor,
    'panel', v_panel
  );
end;
$$;

revoke all on function public.admissions_resolve_interview_participant_emails(uuid)
  from public, anon, authenticated;
grant execute on function public.admissions_resolve_interview_participant_emails(uuid)
  to service_role;

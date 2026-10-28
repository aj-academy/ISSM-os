-- Close the score-lock window left by 20261025150000.
-- set_config(..., true) lasts for the calling transaction. Clearing the flag
-- before the function returns stops a later statement in that transaction
-- from changing a finalized or unverified score.
-- No table changes. No data changes.

create or replace function public.admissions_met_record_evaluation(
  p_institution_id uuid,
  p_attempt_id uuid,
  p_actor_user_id uuid,
  p_action text,
  p_remarks text,
  p_draft_score numeric,
  p_draft_max numeric,
  p_items jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.admission_met_attempts%rowtype;
  v_test public.admission_met_tests%rowtype;
  v_item jsonb;
  v_q record;
  v_marks numeric(10,2);
  v_note text;
  v_qid uuid;
  v_awarded numeric(10,2);
  v_score numeric(10,2) := 0;
  v_max numeric(10,2) := 0;
  v_pct numeric(6,2);
  v_result text;
  v_manual boolean;
  v_before_score numeric(10,2);
  v_before_result text;
  v_now timestamptz := now();
begin
  if p_action not in ('DRAFT', 'FINALIZE', 'CORRECT') then
    raise exception 'ADMISSIONS_VALIDATION: evaluation action is not valid';
  end if;

  select * into v_attempt
  from public.admission_met_attempts
  where id = p_attempt_id
  for update;

  if not found or v_attempt.institution_id is distinct from p_institution_id then
    raise exception 'ADMISSIONS_NOT_FOUND: attempt';
  end if;

  if v_attempt.status not in ('PENDING_REVIEW', 'SUBMITTED') then
    raise exception 'ADMISSIONS_VALIDATION: only a submitted attempt can be evaluated';
  end if;

  if p_action = 'CORRECT' then
    if v_attempt.evaluation_status is distinct from 'FINAL' then
      raise exception 'ADMISSIONS_VALIDATION: only a finalized score can be corrected';
    end if;
    if p_reason is null or char_length(btrim(p_reason)) < 10 or char_length(btrim(p_reason)) > 1000 then
      raise exception 'ADMISSIONS_VALIDATION: a correction needs a reason between 10 and 1000 characters';
    end if;
  elsif v_attempt.evaluation_status = 'FINAL' then
    raise exception 'ADMISSIONS_VALIDATION: finalized score is locked';
  end if;

  select * into v_test
  from public.admission_met_tests
  where id = v_attempt.met_test_id
    and institution_id = p_institution_id;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: attempt';
  end if;

  if p_action in ('FINALIZE', 'CORRECT') then
    perform set_config('issm.assessment_correction', 'allow', true);
  end if;

  if p_remarks is not null and char_length(p_remarks) > 4000 then
    raise exception 'ADMISSIONS_VALIDATION: remarks are too long';
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for v_item in select value from jsonb_array_elements(p_items)
    loop
      begin
        v_qid := (v_item->>'question_id')::uuid;
      exception when others then
        raise exception 'ADMISSIONS_VALIDATION: a mark refers to an unknown question';
      end;
      begin
        v_marks := nullif(v_item->>'marks', '')::numeric;
      exception when others then
        raise exception 'ADMISSIONS_VALIDATION: marks must be a number';
      end;
      v_note := nullif(left(coalesce(v_item->>'note', ''), 2000), '');

      select * into v_q
      from public.admission_met_questions
      where id = v_qid
        and test_id = v_test.id
        and institution_id = p_institution_id;
      if not found then
        raise exception 'ADMISSIONS_VALIDATION: a mark refers to an unknown question';
      end if;
      if v_marks is null or v_marks < 0 or v_marks > v_q.marks then
        raise exception 'ADMISSIONS_VALIDATION: marks must be between 0 and the question maximum';
      end if;

      insert into public.admission_met_attempt_answers as a (
        institution_id, attempt_id, question_id, answer, marks_awarded, proposed_marks, evaluator_note, updated_at
      ) values (
        p_institution_id, v_attempt.id, v_qid, '[]'::jsonb, v_marks, v_marks, v_note, v_now
      )
      on conflict (attempt_id, question_id) do update
      set marks_awarded = excluded.marks_awarded,
          proposed_marks = excluded.proposed_marks,
          evaluator_note = excluded.evaluator_note,
          updated_at = v_now;
    end loop;
  end if;

  if v_test.delivery_mode = 'HTML'
     and p_draft_score is not null
     and p_draft_max is not null
     and (p_draft_max <= 0 or p_draft_score < 0 or p_draft_score > p_draft_max) then
    raise exception 'ADMISSIONS_VALIDATION: official marks must be between 0 and the maximum';
  end if;

  if v_test.delivery_mode = 'HTML' then
    if p_action in ('FINALIZE', 'CORRECT') then
      if p_draft_score is null or p_draft_max is null or p_draft_max <= 0 or p_draft_score < 0 or p_draft_score > p_draft_max then
        raise exception 'ADMISSIONS_VALIDATION: enter official marks; the HTML score is not official';
      end if;
      v_score := round(p_draft_score, 2);
      v_max := round(p_draft_max, 2);
    end if;
  else
    for v_q in
      select q.id, q.question_type, q.difficulty, q.marks, q.is_required, a.marks_awarded
      from public.admission_met_questions q
      left join public.admission_met_attempt_answers a
        on a.question_id = q.id
       and a.attempt_id = v_attempt.id
      where q.test_id = v_test.id
        and q.institution_id = p_institution_id
    loop
      v_manual := v_q.question_type = 'SHORT_TEXT' and coalesce(v_q.difficulty, '') is distinct from 'SHORT_ANSWER';
      v_awarded := v_q.marks_awarded;
      if v_manual and v_awarded is null then
        if coalesce(v_q.is_required, true) and p_action in ('FINALIZE', 'CORRECT') then
          raise exception 'ADMISSIONS_VALIDATION: enter marks for every required written answer';
        end if;
        v_awarded := 0;
      end if;
      v_max := v_max + coalesce(v_q.marks, 0);
      v_score := v_score + coalesce(v_awarded, 0);
    end loop;
    if p_action in ('FINALIZE', 'CORRECT') and v_max <= 0 then
      raise exception 'ADMISSIONS_VALIDATION: this assessment has no marks to finalize';
    end if;
  end if;

  if v_score < 0 then v_score := 0; end if;

  v_before_score := v_attempt.score;
  v_before_result := v_attempt.result;

  if p_action = 'DRAFT' then
    update public.admission_met_attempts
    set evaluation_status = 'DRAFT',
        evaluator_remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
        draft_score = case when v_test.delivery_mode = 'HTML' then p_draft_score else v_score end,
        draft_max_score = case when v_test.delivery_mode = 'HTML' then p_draft_max else v_max end,
        evaluation_updated_at = v_now,
        updated_at = v_now
    where id = v_attempt.id
    returning * into v_attempt;

    insert into public.admission_met_evaluation_events (
      institution_id, attempt_id, actor_user_id, action, before_score, after_score, before_result, after_result
    ) values (
      p_institution_id, v_attempt.id, p_actor_user_id, 'DRAFT', v_before_score, v_attempt.score, v_before_result, v_attempt.result
    );
  else
    v_pct := case when v_max > 0 then round((v_score / v_max) * 100.0, 2) else 0 end;
    v_result := case when v_pct >= v_test.pass_mark then 'PASS' else 'FAIL' end;

    update public.admission_met_attempts
    set status = 'SUBMITTED',
        score = v_score,
        max_score = v_max,
        percentage = v_pct,
        result = v_result,
        score_verification = 'SERVER',
        evaluation_status = 'FINAL',
        evaluator_remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
        draft_score = v_score,
        draft_max_score = v_max,
        evaluation_updated_at = v_now,
        evaluation_finalized_at = v_now,
        evaluation_finalized_by = p_actor_user_id,
        updated_at = v_now
    where id = v_attempt.id
    returning * into v_attempt;

    insert into public.admission_met_evaluation_events (
      institution_id, attempt_id, actor_user_id, action, reason, before_score, after_score, before_result, after_result
    ) values (
      p_institution_id,
      v_attempt.id,
      p_actor_user_id,
      p_action,
      case when p_action = 'CORRECT' then btrim(p_reason) else null end,
      v_before_score,
      v_attempt.score,
      v_before_result,
      v_attempt.result
    );
  end if;

  perform set_config('issm.assessment_correction', '', true);

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'evaluation_status', v_attempt.evaluation_status,
    'score', v_attempt.score,
    'max_score', v_attempt.max_score,
    'percentage', v_attempt.percentage,
    'result', v_attempt.result,
    'score_verification', v_attempt.score_verification
  );
end;
$$;

revoke all on function public.admissions_met_record_evaluation(uuid, uuid, uuid, text, text, numeric, numeric, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.admissions_met_record_evaluation(uuid, uuid, uuid, text, text, numeric, numeric, jsonb, text)
  to service_role;


-- =============================================================================
-- ISSM-OS — Approved Admission Journey Refinement (Stage 5: Unified Counselling
-- Workspace & Application-Ownership-Aware Permissions)
--
-- 1. Fixes is_admissions_discussion_manager() role_code bug ('COUNSELLOR' instead
--    of 'ADMISSIONS_COUNSELLOR') and enforces application-ownership RLS on
--    admission_counsellor_discussions and admission_fee_discussions.
-- 2. Adds campus visit scheduling, attendance, parent participation, and student
--    discussion columns to admission_counsellor_discussions.
-- 3. Adds physical acceptance, mandatory remarks, print & registered-email tracking
--    to admission_offers.
-- 4. Introduces is_admissions_authorized_for_application_action(p_application_id)
--    so assigned counsellors can perform selection, offer issuance, physical
--    acceptance, and direct confirmation on THEIR OWN applications ONLY — never
--    granting unrestricted admin authority.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Ownership-aware authorization helper (preserves institution + REAL/TEST isolation)
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_authorized_for_application_action(
  p_application_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_uid uuid := auth.uid();
  v_app record;
begin
  if v_uid is null or v_inst is null or p_application_id is null then
    return false;
  end if;

  select a.id, a.institution_id, a.assigned_to_user_id
  into v_app
  from public.admission_applications a
  where a.id = p_application_id
    and a.institution_id = v_inst;

  if not found then
    return false;
  end if;

  -- Portfolio admins (ADMISSIONS_ADMIN, ADMISSIONS_MANAGER, MODULE_ADMIN, GLOBAL_SUPER_ADMIN)
  -- retain management access across their institution (unless overridden by active COUNSELLOR precedence).
  if public.is_admissions_portfolio_admin()
     and not exists (
       select 1
       from public.admissions_staff_memberships m
       where m.institution_id = v_inst
         and m.user_id = v_uid
         and m.status = 'ACTIVE'
         and m.role_code = 'COUNSELLOR'
     )
  then
    return true;
  end if;

  -- Active COUNSELLOR can act strictly on applications assigned to them.
  if exists (
    select 1
    from public.admissions_staff_memberships m
    where m.institution_id = v_inst
      and m.user_id = v_uid
      and m.status = 'ACTIVE'
      and m.role_code = 'COUNSELLOR'
  ) then
    return v_app.assigned_to_user_id = v_uid;
  end if;

  return false;
end;
$$;

revoke all on function public.is_admissions_authorized_for_application_action(uuid)
  from public, anon;
grant execute on function public.is_admissions_authorized_for_application_action(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Fix is_admissions_discussion_manager() role_code bug & tighten discussion RLS
-- ---------------------------------------------------------------------------
create or replace function public.is_admissions_discussion_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_admissions_portfolio_admin()
    or exists (
      select 1
      from public.admissions_staff_memberships m
      where m.institution_id = public.current_app_user_institution_id()
        and m.user_id = auth.uid()
        and m.status = 'ACTIVE'
        and m.role_code in ('ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR', 'APPLICATION_REVIEWER')
    );
$$;

revoke all on function public.is_admissions_discussion_manager() from public, anon;
grant execute on function public.is_admissions_discussion_manager() to authenticated;

drop policy if exists admission_counsellor_discussions_select on public.admission_counsellor_discussions;
drop policy if exists admission_counsellor_discussions_select_reader on public.admission_counsellor_discussions;
create policy admission_counsellor_discussions_select_scoped
  on public.admission_counsellor_discussions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.admissions_application_visible_to_current_user(application_id)
  );

drop policy if exists admission_counsellor_discussions_insert_manager on public.admission_counsellor_discussions;
create policy admission_counsellor_discussions_insert_scoped
  on public.admission_counsellor_discussions for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_authorized_for_application_action(application_id)
  );

drop policy if exists admission_counsellor_discussions_update_manager on public.admission_counsellor_discussions;
create policy admission_counsellor_discussions_update_scoped
  on public.admission_counsellor_discussions for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_authorized_for_application_action(application_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_authorized_for_application_action(application_id)
  );

drop policy if exists admission_fee_discussions_select on public.admission_fee_discussions;
drop policy if exists admission_fee_discussions_select_reader on public.admission_fee_discussions;
create policy admission_fee_discussions_select_scoped
  on public.admission_fee_discussions for select to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.admissions_application_visible_to_current_user(application_id)
  );

drop policy if exists admission_fee_discussions_insert_manager on public.admission_fee_discussions;
create policy admission_fee_discussions_insert_scoped
  on public.admission_fee_discussions for insert to authenticated
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_authorized_for_application_action(application_id)
  );

drop policy if exists admission_fee_discussions_update_manager on public.admission_fee_discussions;
create policy admission_fee_discussions_update_scoped
  on public.admission_fee_discussions for update to authenticated
  using (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_authorized_for_application_action(application_id)
  )
  with check (
    institution_id = public.current_app_user_institution_id()
    and public.is_admissions_authorized_for_application_action(application_id)
  );

-- ---------------------------------------------------------------------------
-- 3. Campus visit, parent participation & student discussion fields
-- ---------------------------------------------------------------------------
alter table public.admission_counsellor_discussions
  add column if not exists campus_visit_scheduled_at timestamptz,
  add column if not exists campus_visit_status text not null default 'NOT_SCHEDULED',
  add column if not exists campus_visit_attended_at timestamptz,
  add column if not exists parent_participated boolean not null default false,
  add column if not exists parent_name text,
  add column if not exists parent_relation text,
  add column if not exists parent_remarks text,
  add column if not exists student_discussion_notes text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'admission_counsellor_discussions_campus_visit_status_check'
  ) then
    alter table public.admission_counsellor_discussions
      add constraint admission_counsellor_discussions_campus_visit_status_check
      check (campus_visit_status in ('NOT_SCHEDULED', 'SCHEDULED', 'ATTENDED', 'NO_SHOW', 'CANCELLED'));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Physical offer acceptance, printing & registered-email tracking
-- ---------------------------------------------------------------------------
alter table public.admission_offers
  add column if not exists acceptance_mode text,
  add column if not exists acceptance_remarks text,
  add column if not exists physical_printed_at timestamptz,
  add column if not exists physical_printed_by uuid references public.users (id) on delete set null,
  add column if not exists emailed_to_registered_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'admission_offers_acceptance_mode_check'
  ) then
    alter table public.admission_offers
      add constraint admission_offers_acceptance_mode_check
      check (acceptance_mode is null or acceptance_mode in ('DIGITAL', 'PHYSICAL'));
  end if;
end $$;

-- Ownership-aware RPC for recording physical offer acceptance with mandatory remarks
create or replace function public.record_physical_offer_acceptance(
  p_offer_id uuid,
  p_remarks text
)
returns public.admission_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_offers%rowtype;
  v_after public.admission_offers%rowtype;
  v_remarks text := btrim(coalesce(p_remarks, ''));
begin
  if auth.uid() is null or v_inst is null then
    raise exception 'ADMISSIONS_FORBIDDEN: authentication required';
  end if;

  if length(v_remarks) < 5 or length(v_remarks) > 1000 then
    raise exception 'ADMISSIONS_VALIDATION: physical acceptance remarks are mandatory (5 to 1000 characters)';
  end if;

  select * into v_before
  from public.admission_offers
  where id = p_offer_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: offer was not found';
  end if;

  if not public.is_admissions_authorized_for_application_action(v_before.application_id) then
    raise exception 'ADMISSIONS_FORBIDDEN: you are not authorized to record acceptance for this application';
  end if;

  if v_before.status <> 'ISSUED' then
    raise exception 'ADMISSIONS_VALIDATION: only ISSUED offers can be accepted';
  end if;

  update public.admission_offers
  set status = 'ACCEPTED',
      acceptance_mode = 'PHYSICAL',
      acceptance_remarks = v_remarks,
      accepted_at = now(),
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_offer_id
    and institution_id = v_inst
  returning * into v_after;

  insert into public.admission_offer_events (
    institution_id, offer_id, event_type, from_status, to_status, remarks, performed_by, performed_at
  ) values (
    v_inst, v_after.id, 'OFFER_ACCEPTED', v_before.status, 'ACCEPTED',
    'Physical acceptance recorded: ' || v_remarks, auth.uid(), now()
  );

  perform public.admissions_crm_write_required_audit(
    'OFFER_ACCEPTED_PHYSICAL',
    'ADMISSION_OFFER',
    v_after.id,
    jsonb_build_object('status', v_before.status),
    jsonb_build_object(
      'status', v_after.status,
      'acceptance_mode', 'PHYSICAL',
      'acceptance_remarks', v_remarks
    )
  );

  return v_after;
end;
$$;

revoke all on function public.record_physical_offer_acceptance(uuid, text) from public, anon;
grant execute on function public.record_physical_offer_acceptance(uuid, text) to authenticated;

-- Ownership-aware RPC to record physical printing of an issued offer
create or replace function public.mark_offer_physically_printed(p_offer_id uuid)
returns public.admission_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_row public.admission_offers%rowtype;
begin
  select * into v_row
  from public.admission_offers
  where id = p_offer_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: offer was not found';
  end if;

  if not public.is_admissions_authorized_for_application_action(v_row.application_id) then
    raise exception 'ADMISSIONS_FORBIDDEN: not authorized for this application';
  end if;

  update public.admission_offers
  set physical_printed_at = now(),
      physical_printed_by = auth.uid(),
      updated_by = auth.uid()
  where id = p_offer_id
    and institution_id = v_inst
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.mark_offer_physically_printed(uuid) from public, anon;
grant execute on function public.mark_offer_physically_printed(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- 5. Ownership-aware Selection & Offer Issuance RPCs (assigned counsellor + admins)
-- ---------------------------------------------------------------------------
create or replace function public.make_admission_selection_decision(
  p_application_id uuid,
  p_decision text,
  p_decision_reason text,
  p_remarks text
)
returns public.admission_selection_decisions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%rowtype;
  v_before public.admission_selection_decisions%rowtype;
  v_row public.admission_selection_decisions%rowtype;
  v_interview_rec text;
  v_override boolean := false;
  v_from text;
  v_exists boolean := false;
begin
  if not public.is_admissions_authorized_for_application_action(p_application_id) then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  if p_decision not in ('SELECTED', 'WAITLISTED', 'REJECTED', 'HOLD') then
    raise exception 'ADMISSIONS_VALIDATION: invalid selection decision';
  end if;
  if p_decision in ('REJECTED', 'HOLD')
     and length(btrim(coalesce(p_decision_reason, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: reason is required for %', p_decision;
  end if;

  select * into v_app
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: application was not found';
  end if;
  if v_app.status = 'CANCELLED' then
    raise exception 'ADMISSIONS_VALIDATION: cancelled applications cannot be decided';
  end if;
  if v_app.status <> 'SUBMITTED' then
    raise exception 'ADMISSIONS_VALIDATION: only submitted applications can be decided';
  end if;

  select * into v_before
  from public.admission_selection_decisions
  where application_id = p_application_id
    and institution_id = v_inst
  for update;
  v_exists := found;

  if v_exists then
    if exists (
      select 1 from public.admission_offers o
      where o.application_id = p_application_id
        and o.institution_id = v_inst
        and o.status = 'ACCEPTED'
    ) then
      raise exception 'ADMISSIONS_VALIDATION: selection cannot change after offer acceptance';
    end if;

    if v_before.decision = p_decision then
      return v_before;
    end if;
    if v_before.decision = 'SELECTED' and p_decision <> 'SELECTED' then
      if exists (
        select 1 from public.admission_offers o
        where o.application_id = p_application_id
          and o.institution_id = v_inst
          and o.status in ('DRAFT', 'ISSUED')
      ) then
        raise exception 'ADMISSIONS_VALIDATION: withdraw or resolve active offer before changing selection';
      end if;
    end if;
  end if;

  if p_decision = 'SELECTED'
     and not public.admission_application_selection_gate_ok(p_application_id) then
    raise exception 'ADMISSIONS_VALIDATION: application is not ready for selection';
  end if;

  select i.final_recommendation into v_interview_rec
  from public.admission_interviews i
  join public.admission_interview_rounds r
    on r.id = i.interview_round_id
   and r.institution_id = i.institution_id
  where i.application_id = p_application_id
    and i.institution_id = v_inst
    and i.status = 'COMPLETED'
  order by r.round_order desc, i.attempt_number desc
  limit 1;

  if p_decision = 'SELECTED'
     and v_interview_rec = 'NOT_RECOMMENDED'
     and length(btrim(coalesce(p_remarks, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: remarks required when selecting against NOT_RECOMMENDED interview';
  end if;
  if p_decision = 'SELECTED' and v_interview_rec = 'NOT_RECOMMENDED' then
    v_override := true;
  end if;
  if p_decision = 'REJECTED'
     and v_interview_rec = 'RECOMMENDED'
     and length(btrim(coalesce(p_remarks, ''))) = 0 then
    raise exception 'ADMISSIONS_VALIDATION: remarks required when rejecting against RECOMMENDED interview';
  end if;
  if p_decision = 'REJECTED' and v_interview_rec = 'RECOMMENDED' then
    v_override := true;
  end if;

  if not v_exists then
    insert into public.admission_selection_decisions (
      institution_id, application_id, decision, decision_reason, remarks,
      interview_recommendation_at_decision, override_interview,
      decided_by, decided_at, revision, created_by, updated_by
    ) values (
      v_inst, p_application_id, p_decision,
      nullif(btrim(coalesce(p_decision_reason, '')), ''),
      nullif(btrim(coalesce(p_remarks, '')), ''),
      v_interview_rec, v_override,
      auth.uid(), now(), 1, auth.uid(), auth.uid()
    )
    returning * into v_row;
    v_from := 'PENDING';
  else
    v_from := v_before.decision;
    update public.admission_selection_decisions
    set decision = p_decision,
        decision_reason = nullif(btrim(coalesce(p_decision_reason, '')), ''),
        remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
        interview_recommendation_at_decision = v_interview_rec,
        override_interview = v_override,
        decided_by = auth.uid(),
        decided_at = now(),
        revision = v_before.revision + 1,
        updated_by = auth.uid(),
        updated_at = now()
    where id = v_before.id
      and institution_id = v_inst
    returning * into v_row;
  end if;

  insert into public.admission_selection_events (
    institution_id, application_id, selection_decision_id,
    event_type, from_decision, to_decision, reason, remarks, performed_by
  ) values (
    v_inst, p_application_id, v_row.id,
    case when v_override then 'SELECTION_OVERRIDE' else 'SELECTION_DECIDED' end,
    v_from, p_decision,
    nullif(btrim(coalesce(p_decision_reason, '')), ''),
    nullif(btrim(coalesce(p_remarks, '')), ''),
    auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    case when v_override then 'SELECTION_OVERRIDE' else 'SELECTION_DECIDED' end,
    'ADMISSION_SELECTION_DECISION',
    v_row.id,
    case when v_exists
      then jsonb_build_object('id', v_before.id, 'decision', v_from)
      else null end,
    jsonb_build_object(
      'id', v_row.id,
      'application_id', v_row.application_id,
      'decision', v_row.decision,
      'override_interview', v_row.override_interview,
      'revision', v_row.revision
    )
  );

  return v_row;
end;
$$;

revoke all on function public.make_admission_selection_decision(uuid, text, text, text) from public, anon;
grant execute on function public.make_admission_selection_decision(uuid, text, text, text) to authenticated;

create or replace function public.create_admission_offer(
  p_application_id uuid,
  p_valid_until timestamptz,
  p_conditions_text text,
  p_instructions_text text
)
returns public.admission_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_app public.admission_applications%rowtype;
  v_sel public.admission_selection_decisions%rowtype;
  v_row public.admission_offers%rowtype;
  v_number text;
  v_version integer;
begin
  if not public.is_admissions_authorized_for_application_action(p_application_id) then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  select * into v_app
  from public.admission_applications
  where id = p_application_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: application was not found';
  end if;

  if v_app.awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Select an awarding university before creating an offer.';
  end if;
  if not public.admission_awarding_university_allowed_for_offering(
    v_inst, v_app.admission_program_offering_id, v_app.awarding_university_id
  ) then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is not allowed for this programme offering';
  end if;

  select * into v_sel
  from public.admission_selection_decisions
  where application_id = p_application_id
    and institution_id = v_inst
  for update;
  if not found or v_sel.decision <> 'SELECTED' then
    raise exception 'ADMISSIONS_VALIDATION: offer requires SELECTED decision';
  end if;

  if exists (
    select 1 from public.admission_offers o
    where o.application_id = p_application_id
      and o.institution_id = v_inst
      and o.status in ('DRAFT', 'ISSUED')
  ) then
    raise exception 'ADMISSIONS_VALIDATION: an active offer already exists';
  end if;

  select coalesce(max(version), 0) + 1 into v_version
  from public.admission_offers
  where application_id = p_application_id
    and institution_id = v_inst;

  v_number := public.admissions_next_offer_number(v_inst);

  insert into public.admission_offers (
    institution_id, application_id, selection_decision_id,
    admission_program_offering_id, awarding_university_id,
    offer_number, version, status,
    valid_until, conditions_text, instructions_text,
    created_by, updated_by
  ) values (
    v_inst, p_application_id, v_sel.id,
    v_app.admission_program_offering_id, v_app.awarding_university_id,
    v_number, v_version, 'DRAFT',
    p_valid_until,
    nullif(btrim(coalesce(p_conditions_text, '')), ''),
    nullif(btrim(coalesce(p_instructions_text, '')), ''),
    auth.uid(), auth.uid()
  )
  returning * into v_row;

  insert into public.admission_offer_events (
    institution_id, offer_id, event_type, from_status, to_status, performed_by
  ) values (
    v_inst, v_row.id, 'OFFER_CREATED', null, 'DRAFT', auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'OFFER_CREATED',
    'ADMISSION_OFFER',
    v_row.id,
    null,
    jsonb_build_object(
      'id', v_row.id,
      'application_id', v_row.application_id,
      'offer_number', v_row.offer_number,
      'version', v_row.version,
      'awarding_university_id', v_row.awarding_university_id,
      'status', v_row.status
    )
  );

  return v_row;
end;
$$;

revoke all on function public.create_admission_offer(uuid, timestamptz, text, text) from public, anon;
grant execute on function public.create_admission_offer(uuid, timestamptz, text, text) to authenticated;

create or replace function public.issue_admission_offer(
  p_offer_id uuid,
  p_letter_html text
)
returns public.admission_offers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
  v_before public.admission_offers%rowtype;
  v_row public.admission_offers%rowtype;
  v_app record;
  v_offering record;
  v_intake record;
  v_cycle record;
  v_univ record;
  v_inst_name text;
  v_applicant_name text;
  v_letter text;
begin
  select * into v_before
  from public.admission_offers
  where id = p_offer_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'ADMISSIONS_NOT_FOUND: offer was not found';
  end if;

  if not public.is_admissions_authorized_for_application_action(v_before.application_id) then
    raise exception 'ADMISSIONS_FORBIDDEN: you do not have access';
  end if;

  if v_before.status = 'ISSUED' then
    return v_before;
  end if;
  if v_before.status <> 'DRAFT' then
    raise exception 'ADMISSIONS_VALIDATION: only DRAFT offers can be issued';
  end if;
  if v_before.valid_until is null or v_before.valid_until <= now() then
    raise exception 'ADMISSIONS_VALIDATION: offer validity must be in the future';
  end if;

  select a.application_number, a.admission_program_offering_id, a.awarding_university_id,
         ap.first_name, ap.middle_name, ap.last_name
  into v_app
  from public.admission_applications a
  join public.admission_applicants ap
    on ap.id = a.applicant_id
   and ap.institution_id = a.institution_id
  where a.id = v_before.application_id
    and a.institution_id = v_inst;

  if v_app.awarding_university_id is null then
    raise exception 'ADMISSIONS_VALIDATION: Select and confirm the awarding university before confirming admission.';
  end if;
  if v_before.awarding_university_id is distinct from v_app.awarding_university_id then
    raise exception 'ADMISSIONS_VALIDATION: The accepted offer does not match the selected awarding university. Reissue the offer before confirming admission.';
  end if;

  select p.name, o.admission_intake_id into v_offering
  from public.admission_program_offerings o
  join public.programmes p
    on p.id = o.programme_id
   and p.institution_id = o.institution_id
  where o.id = v_before.admission_program_offering_id
    and o.institution_id = v_inst;

  select i.name, i.admission_cycle_id into v_intake
  from public.admission_intakes i
  where i.id = v_offering.admission_intake_id
    and i.institution_id = v_inst;

  select c.name into v_cycle
  from public.admission_cycles c
  where c.id = v_intake.admission_cycle_id
    and c.institution_id = v_inst;

  select u.code, u.name into v_univ
  from public.admission_awarding_universities u
  where u.id = v_app.awarding_university_id
    and u.institution_id = v_inst
    and u.status = 'ACTIVE';
  if not found then
    raise exception 'ADMISSIONS_VALIDATION: awarding university is inactive';
  end if;

  select name into v_inst_name
  from public.institutions
  where id = v_inst;

  v_applicant_name := btrim(concat_ws(' ',
    v_app.first_name,
    nullif(v_app.middle_name, ''),
    v_app.last_name
  ));

  v_letter := coalesce(
    nullif(btrim(coalesce(p_letter_html, '')), ''),
    format(
      $html$
<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Admission Offer %s</title>
<style>
body{font-family:Georgia,serif;color:#1a1a1a;margin:2rem;line-height:1.5}
h1{font-size:1.5rem;margin:0 0 .5rem} .meta{color:#444;margin-bottom:1.5rem}
table{border-collapse:collapse;width:100%%;max-width:40rem}
td{padding:.35rem .5rem;border-bottom:1px solid #ddd;vertical-align:top}
td:first-child{font-weight:600;width:40%%}
</style></head><body>
<h1>Admission Offer</h1>
<p class="meta">%s</p>
<table>
<tr><td>Offer Number</td><td>%s</td></tr>
<tr><td>Applicant</td><td>%s</td></tr>
<tr><td>Application Number</td><td>%s</td></tr>
<tr><td>Programme</td><td>%s</td></tr>
<tr><td>Awarding University</td><td>%s</td></tr>
<tr><td>Intake</td><td>%s</td></tr>
<tr><td>Admission Cycle</td><td>%s</td></tr>
<tr><td>Valid Until</td><td>%s</td></tr>
</table>
</body></html>
$html$,
      v_before.offer_number,
      coalesce(v_inst_name, 'Institution'),
      v_before.offer_number,
      v_applicant_name,
      v_app.application_number,
      coalesce(v_offering.name, ''),
      coalesce(v_univ.name, ''),
      coalesce(v_intake.name, ''),
      coalesce(v_cycle.name, ''),
      to_char(v_before.valid_until at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC')
    )
  );

  update public.admission_offers
  set status = 'ISSUED',
      issued_at = now(),
      issued_by = auth.uid(),
      awarding_university_id = v_app.awarding_university_id,
      snapshot_applicant_name = v_applicant_name,
      snapshot_application_number = v_app.application_number,
      snapshot_programme_name = v_offering.name,
      snapshot_intake_name = v_intake.name,
      snapshot_cycle_name = v_cycle.name,
      snapshot_institution_name = v_inst_name,
      snapshot_awarding_university_name = v_univ.name,
      snapshot_awarding_university_code = v_univ.code,
      letter_html = v_letter,
      updated_by = auth.uid(),
      updated_at = now()
  where id = p_offer_id
    and institution_id = v_inst
  returning * into v_row;

  insert into public.admission_offer_events (
    institution_id, offer_id, event_type, from_status, to_status, performed_by
  ) values (
    v_inst, v_row.id, 'OFFER_ISSUED', 'DRAFT', 'ISSUED', auth.uid()
  );

  perform public.admissions_crm_write_required_audit(
    'OFFER_ISSUED',
    'ADMISSION_OFFER',
    v_row.id,
    jsonb_build_object('id', v_before.id, 'status', v_before.status),
    jsonb_build_object(
      'id', v_row.id,
      'status', v_row.status,
      'offer_number', v_row.offer_number,
      'awarding_university_id', v_row.awarding_university_id,
      'issued_at', v_row.issued_at
    )
  );

  return v_row;
end;
$$;

revoke all on function public.issue_admission_offer(uuid, text) from public, anon;
grant execute on function public.issue_admission_offer(uuid, text) to authenticated;

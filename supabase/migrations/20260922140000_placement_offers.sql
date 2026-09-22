-- ISSM College OS
-- Placement Phase 10: Offers
-- Additive only. Does not modify P9 tables. Does not set placed_flag. Does not create P11 tables. No UI.
-- Mutations exclusively via SECURITY DEFINER RPCs.
--
-- Source authority: placement_final_selection_results (status = SELECTED)
--   with header placement_final_selections (status = PUBLISHED | CLOSED)
--
-- Student projection: list_own_placement_offers() — excludes staff_remarks, correction_*, *_by actors, created_by
-- Staff identifiers: list_placement_offer_identifiers(drive_id) — register_number, full_name only
-- PGRST embed hint: placement_final_selection_results!placement_offers_result_institution_fkey

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.placement_offers (
  id                        uuid          primary key default gen_random_uuid(),
  institution_id            uuid          not null references public.institutions (id) on delete restrict,
  final_selection_result_id uuid          not null references public.placement_final_selection_results (id) on delete restrict,
  drive_id                  uuid          not null,
  company_id                uuid          not null,
  student_id                uuid          not null references public.student_profiles (id) on delete restrict,
  offered_role              text          not null,
  offered_location          text,
  employment_type           text          not null,
  currency                  text          not null default 'INR',
  annual_ctc                numeric(14,2),
  fixed_compensation        numeric(14,2),
  variable_compensation     numeric(14,2),
  stipend                   numeric(14,2),
  offer_date                date,
  acceptance_deadline       timestamptz,
  expected_joining_date     date,
  offer_letter_reference    text,
  status                    text          not null default 'DRAFT',
  decline_reason_code       text,
  decline_reason_text       text,
  student_decision_at       timestamptz,
  published_at              timestamptz,
  published_by              uuid          references public.users (id) on delete restrict,
  withdrawn_at              timestamptz,
  withdrawn_by              uuid          references public.users (id) on delete restrict,
  withdrawal_reason         text,
  correction_reason         text,
  corrected_at              timestamptz,
  corrected_by              uuid          references public.users (id) on delete restrict,
  staff_remarks             text,
  created_at                timestamptz   not null default now(),
  updated_at                timestamptz   not null default now(),
  created_by                uuid          references public.users (id) on delete restrict,
  updated_by                uuid          references public.users (id) on delete restrict,

  constraint placement_offers_result_institution_fkey
    foreign key (final_selection_result_id, institution_id)
    references public.placement_final_selection_results (id, institution_id)
    on delete restrict,
  constraint placement_offers_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,

  constraint placement_offers_status_check check (
    status in ('DRAFT','READY_TO_PUBLISH','PUBLISHED','ACCEPTED','DECLINED','WITHDRAWN','EXPIRED')
  ),
  constraint placement_offers_employment_type_check check (
    employment_type in ('FULL_TIME','INTERNSHIP','INTERNSHIP_WITH_PPO','APPRENTICESHIP','CONTRACT','OTHER')
  ),
  constraint placement_offers_currency_check check (currency = 'INR'),
  constraint placement_offers_annual_ctc_check check (annual_ctc is null or annual_ctc >= 0),
  constraint placement_offers_fixed_comp_check check (fixed_compensation is null or fixed_compensation >= 0),
  constraint placement_offers_variable_comp_check check (variable_compensation is null or variable_compensation >= 0),
  constraint placement_offers_stipend_check check (stipend is null or stipend >= 0),
  constraint placement_offers_offered_role_len_check check (char_length(offered_role) <= 160),
  constraint placement_offers_offered_location_len_check check (offered_location is null or char_length(offered_location) <= 160),
  constraint placement_offers_offer_letter_ref_len_check check (offer_letter_reference is null or char_length(offer_letter_reference) <= 500),
  constraint placement_offers_decline_reason_text_len_check check (decline_reason_text is null or char_length(decline_reason_text) <= 1000),
  constraint placement_offers_withdrawal_reason_len_check check (withdrawal_reason is null or char_length(withdrawal_reason) <= 500),
  constraint placement_offers_correction_reason_len_check check (correction_reason is null or char_length(correction_reason) <= 500),
  constraint placement_offers_staff_remarks_len_check check (staff_remarks is null or char_length(staff_remarks) <= 4000),
  constraint placement_offers_decline_reason_code_check check (
    decline_reason_code is null
    or decline_reason_code in ('ACCEPTED_ANOTHER_OFFER','COMPENSATION','LOCATION','ROLE_MISMATCH','HIGHER_STUDIES','PERSONAL_REASON','OTHER')
  ),
  -- When ACCEPTED or DECLINED: student_decision_at must be set
  constraint placement_offers_decision_fields_check check (
    status not in ('ACCEPTED','DECLINED') or student_decision_at is not null
  ),
  -- When DECLINED: code required; if code = OTHER then text required
  constraint placement_offers_declined_reason_check check (
    status <> 'DECLINED'
    or (decline_reason_code is not null
        and (decline_reason_code <> 'OTHER' or decline_reason_text is not null))
  ),
  -- When WITHDRAWN: withdrawn_at, withdrawn_by, withdrawal_reason all required
  constraint placement_offers_withdrawn_fields_check check (
    status <> 'WITHDRAWN'
    or (withdrawn_at is not null and withdrawn_by is not null and withdrawal_reason is not null)
  ),
  -- published_at/by null iff status is pre-publication
  constraint placement_offers_published_fields_check check (
    (status in ('DRAFT','READY_TO_PUBLISH') and published_at is null and published_by is null)
    or (status not in ('DRAFT','READY_TO_PUBLISH') and published_at is not null and published_by is not null)
  ),
  -- correction fields are all-or-nothing
  constraint placement_offers_correction_fields_check check (
    (correction_reason is null and corrected_at is null and corrected_by is null)
    or (correction_reason is not null and corrected_at is not null and corrected_by is not null)
  )
);

create unique index placement_offers_result_uidx
  on public.placement_offers (final_selection_result_id);
create unique index placement_offers_id_institution_uidx
  on public.placement_offers (id, institution_id);
create index placement_offers_institution_drive_idx
  on public.placement_offers (institution_id, drive_id);
create index placement_offers_institution_student_idx
  on public.placement_offers (institution_id, student_id);
create index placement_offers_institution_status_idx
  on public.placement_offers (institution_id, status);

comment on table public.placement_offers is
  'Phase 10 placement offer per P9 SELECTED result. One offer per result row (unique on final_selection_result_id).';

create trigger placement_offers_set_updated_at
  before update on public.placement_offers
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Privileges + RLS
-- ---------------------------------------------------------------------------

revoke all on table public.placement_offers from public, anon, authenticated;
grant select on table public.placement_offers to authenticated;

alter table public.placement_offers enable row level security;
alter table public.placement_offers force row level security;

create policy placement_offers_select_operator
  on public.placement_offers for select to authenticated
  using (
    public.current_app_user_is_active()
    and public.is_placement_operator()
    and institution_id = public.current_app_user_institution_id()
  );

create policy placement_offers_select_own_student
  on public.placement_offers for select to authenticated
  using (
    public.current_app_user_is_active()
    and public.is_student()
    and student_id = (
      select sp.id from public.student_profiles sp
      where sp.user_id = auth.uid()
        and sp.institution_id = public.current_app_user_institution_id()
      limit 1
    )
    and status in ('PUBLISHED','ACCEPTED','DECLINED','WITHDRAWN','EXPIRED')
  );

-- ---------------------------------------------------------------------------
-- Audit helper (internal — revoked from all roles)
-- ---------------------------------------------------------------------------

create or replace function public.placement_offer_write_audit(
  p_action    text,
  p_entity_id uuid,
  p_before    jsonb,
  p_after     jsonb,
  p_reason    text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    public.current_app_user_institution_id(),
    auth.uid(),
    'SUPER_ADMIN',
    p_action,
    'PLACEMENT_OFFER',
    p_entity_id,
    p_before,
    p_after,
    nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('source', 'placement_offer_rpc')
  );
end;
$$;

revoke all on function public.placement_offer_write_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Guard helpers (internal — revoked from all roles)
-- ---------------------------------------------------------------------------

create or replace function public.placement_offer_require_operator()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_OFFER_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_OFFER_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_OFFER_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;
  return v_inst;
end;
$$;

revoke all on function public.placement_offer_require_operator()
  from public, anon, authenticated;

-- Validates that the P9 result is SELECTED and its header is PUBLISHED/CLOSED.
-- Returns student_id, drive_id, company_id, and prefill-eligible role/location.
create or replace function public.placement_offer_assert_selected_source(
  p_result_id      uuid,
  p_institution_id uuid,
  out o_student_id        uuid,
  out o_drive_id          uuid,
  out o_company_id        uuid,
  out o_effective_role    text,
  out o_effective_location text
)
returns record
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result  public.placement_final_selection_results%rowtype;
  v_drive   public.placement_drives%rowtype;
  v_hstatus text;
begin
  select * into v_result
  from public.placement_final_selection_results r
  where r.id = p_result_id and r.institution_id = p_institution_id
  for share;
  if not found then
    raise exception 'PLACEMENT_OFFER_SOURCE_NOT_FOUND';
  end if;
  if v_result.status <> 'SELECTED' then
    raise exception 'PLACEMENT_OFFER_SOURCE_NOT_SELECTED';
  end if;

  select fs.status into v_hstatus
  from public.placement_final_selections fs
  where fs.id = v_result.final_selection_id
    and fs.institution_id = p_institution_id;
  if v_hstatus is null or v_hstatus not in ('PUBLISHED','CLOSED') then
    raise exception 'PLACEMENT_OFFER_SOURCE_NOT_PUBLISHED';
  end if;

  select * into v_drive
  from public.placement_drives d
  where d.id = v_result.drive_id and d.institution_id = p_institution_id;
  if not found then
    raise exception 'PLACEMENT_OFFER_DRIVE_NOT_FOUND';
  end if;

  o_student_id         := v_result.student_id;
  o_drive_id           := v_result.drive_id;
  o_company_id         := v_drive.company_id;
  o_effective_role     := coalesce(
    nullif(btrim(coalesce(v_result.selected_role, '')), ''),
    nullif(btrim(coalesce(v_drive.job_role, '')), '')
  );
  o_effective_location := coalesce(
    nullif(btrim(coalesce(v_result.selected_location, '')), ''),
    nullif(btrim(coalesce(v_drive.job_location, '')), '')
  );
end;
$$;

revoke all on function public.placement_offer_assert_selected_source(uuid, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Mutations
-- ---------------------------------------------------------------------------

-- Create a DRAFT offer from a P9 SELECTED result.
-- offered_role and offered_location are prefilled from coalesce(selected_role, drive.job_role/location)
-- if not provided. employment_type is always required.
create or replace function public.create_placement_offer(
  p_final_selection_result_id uuid,
  p_offered_role              text        default null,
  p_offered_location          text        default null,
  p_employment_type           text        default null,
  p_annual_ctc                numeric     default null,
  p_fixed_compensation        numeric     default null,
  p_variable_compensation     numeric     default null,
  p_stipend                   numeric     default null,
  p_offer_date                date        default null,
  p_acceptance_deadline       timestamptz default null,
  p_expected_joining_date     date        default null,
  p_offer_letter_reference    text        default null,
  p_staff_remarks             text        default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst     uuid;
  v_src      record;
  v_role     text;
  v_location text;
  v_emp_type text;
  v_row      public.placement_offers%rowtype;
begin
  v_inst := public.placement_offer_require_operator();
  if p_final_selection_result_id is null then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;

  select * into v_src
  from public.placement_offer_assert_selected_source(p_final_selection_result_id, v_inst);

  v_role := coalesce(nullif(btrim(coalesce(p_offered_role, '')), ''), v_src.o_effective_role);
  if v_role is null or btrim(v_role) = '' then
    raise exception 'PLACEMENT_OFFER_ROLE_REQUIRED';
  end if;

  v_location := coalesce(nullif(btrim(coalesce(p_offered_location, '')), ''), v_src.o_effective_location);

  v_emp_type := nullif(btrim(coalesce(p_employment_type, '')), '');
  if v_emp_type is null then
    raise exception 'PLACEMENT_OFFER_EMPLOYMENT_TYPE_REQUIRED';
  end if;
  if v_emp_type not in ('FULL_TIME','INTERNSHIP','INTERNSHIP_WITH_PPO','APPRENTICESHIP','CONTRACT','OTHER') then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;

  begin
    insert into public.placement_offers (
      institution_id, final_selection_result_id, drive_id, company_id, student_id,
      offered_role, offered_location, employment_type, currency,
      annual_ctc, fixed_compensation, variable_compensation, stipend,
      offer_date, acceptance_deadline, expected_joining_date, offer_letter_reference,
      staff_remarks, status, created_by, updated_by
    ) values (
      v_inst, p_final_selection_result_id,
      v_src.o_drive_id, v_src.o_company_id, v_src.o_student_id,
      v_role, v_location, v_emp_type, 'INR',
      p_annual_ctc, p_fixed_compensation, p_variable_compensation, p_stipend,
      p_offer_date, p_acceptance_deadline, p_expected_joining_date,
      nullif(btrim(coalesce(p_offer_letter_reference, '')), ''),
      nullif(btrim(coalesce(p_staff_remarks, '')), ''),
      'DRAFT', auth.uid(), auth.uid()
    )
    returning * into v_row;
  exception
    when unique_violation     then raise exception 'PLACEMENT_OFFER_DUPLICATE';
    when check_violation      then raise exception 'PLACEMENT_OFFER_VALIDATION';
    when foreign_key_violation then raise exception 'PLACEMENT_OFFER_SOURCE_NOT_FOUND';
  end;

  perform public.placement_offer_write_audit(
    'PLACEMENT_OFFER_CREATED', v_row.id, null, to_jsonb(v_row), null
  );
  return to_jsonb(v_row);
end;
$$;

-- Update term fields on a DRAFT offer. Null clears the field (full-replace semantics).
-- offered_role and employment_type fall back to existing value if blank/null.
create or replace function public.update_placement_offer_draft(
  p_offer_id                  uuid,
  p_offered_role              text        default null,
  p_offered_location          text        default null,
  p_employment_type           text        default null,
  p_annual_ctc                numeric     default null,
  p_fixed_compensation        numeric     default null,
  p_variable_compensation     numeric     default null,
  p_stipend                   numeric     default null,
  p_offer_date                date        default null,
  p_acceptance_deadline       timestamptz default null,
  p_expected_joining_date     date        default null,
  p_offer_letter_reference    text        default null,
  p_staff_remarks             text        default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst     uuid;
  v_before   public.placement_offers%rowtype;
  v_row      public.placement_offers%rowtype;
  v_role     text;
  v_emp_type text;
begin
  v_inst := public.placement_offer_require_operator();
  if p_offer_id is null then raise exception 'PLACEMENT_OFFER_VALIDATION'; end if;

  select * into v_before
  from public.placement_offers o
  where o.id = p_offer_id and o.institution_id = v_inst
  for update;
  if not found then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;
  if v_before.status <> 'DRAFT' then raise exception 'PLACEMENT_OFFER_NOT_DRAFT'; end if;

  v_role := coalesce(nullif(btrim(coalesce(p_offered_role, '')), ''), v_before.offered_role);
  if v_role is null or btrim(v_role) = '' then
    raise exception 'PLACEMENT_OFFER_ROLE_REQUIRED';
  end if;

  v_emp_type := coalesce(nullif(btrim(coalesce(p_employment_type, '')), ''), v_before.employment_type);
  if v_emp_type not in ('FULL_TIME','INTERNSHIP','INTERNSHIP_WITH_PPO','APPRENTICESHIP','CONTRACT','OTHER') then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;

  update public.placement_offers set
    offered_role          = v_role,
    offered_location      = nullif(btrim(coalesce(p_offered_location, '')), ''),
    employment_type       = v_emp_type,
    annual_ctc            = p_annual_ctc,
    fixed_compensation    = p_fixed_compensation,
    variable_compensation = p_variable_compensation,
    stipend               = p_stipend,
    offer_date            = p_offer_date,
    acceptance_deadline   = p_acceptance_deadline,
    expected_joining_date = p_expected_joining_date,
    offer_letter_reference = nullif(btrim(coalesce(p_offer_letter_reference, '')), ''),
    staff_remarks         = nullif(btrim(coalesce(p_staff_remarks, '')), ''),
    updated_by            = auth.uid()
  where id = p_offer_id and institution_id = v_inst
  returning * into v_row;

  perform public.placement_offer_write_audit(
    'PLACEMENT_OFFER_DRAFT_UPDATED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), null
  );
  return to_jsonb(v_row);
end;
$$;

-- Status transitions.
-- Allowed:
--   DRAFT            → READY_TO_PUBLISH  (operator)
--   READY_TO_PUBLISH → DRAFT             (operator)
--   READY_TO_PUBLISH → PUBLISHED         (admin only; validates fields)
--   PUBLISHED        → WITHDRAWN         (admin; reason required)
--   ACCEPTED         → WITHDRAWN         (admin; reason required)
create or replace function public.transition_placement_offer(
  p_id              uuid,
  p_expected_status text,
  p_next_status     text,
  p_reason          text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst    uuid;
  v_before  public.placement_offers%rowtype;
  v_row     public.placement_offers%rowtype;
  v_reason  text;
  v_allowed boolean := false;
  v_action  text;
begin
  v_inst := public.placement_offer_require_operator();
  if p_id is null or p_expected_status is null or p_next_status is null then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;

  if p_next_status in ('PUBLISHED','WITHDRAWN') and not public.is_placements_admin() then
    raise exception 'PLACEMENT_OFFER_FORBIDDEN_TRANSITION';
  end if;

  select * into v_before
  from public.placement_offers o
  where o.id = p_id and o.institution_id = v_inst
  for update;
  if not found then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;
  if v_before.status <> p_expected_status then raise exception 'PLACEMENT_OFFER_CONFLICT'; end if;

  if (p_expected_status = 'DRAFT'            and p_next_status = 'READY_TO_PUBLISH')
  or (p_expected_status = 'READY_TO_PUBLISH' and p_next_status = 'DRAFT')
  or (p_expected_status = 'READY_TO_PUBLISH' and p_next_status = 'PUBLISHED')
  or (p_expected_status = 'PUBLISHED'        and p_next_status = 'WITHDRAWN')
  or (p_expected_status = 'ACCEPTED'         and p_next_status = 'WITHDRAWN')
  then v_allowed := true; end if;
  if not v_allowed then raise exception 'PLACEMENT_OFFER_INVALID_TRANSITION'; end if;

  if p_next_status = 'PUBLISHED' then
    -- Re-validate P9 lineage still SELECTED under PUBLISHED/CLOSED header
    perform public.placement_offer_assert_selected_source(
      v_before.final_selection_result_id, v_inst
    );
    if btrim(coalesce(v_before.offered_role, '')) = '' then
      raise exception 'PLACEMENT_OFFER_ROLE_REQUIRED';
    end if;
    if v_before.employment_type not in ('FULL_TIME','INTERNSHIP','INTERNSHIP_WITH_PPO','APPRENTICESHIP','CONTRACT','OTHER') then
      raise exception 'PLACEMENT_OFFER_VALIDATION';
    end if;
    -- Compensation non-negativity is enforced by check constraints; guard against stale nulls via coalesce
    if coalesce(v_before.annual_ctc, 0) < 0
    or coalesce(v_before.fixed_compensation, 0) < 0
    or coalesce(v_before.variable_compensation, 0) < 0
    or coalesce(v_before.stipend, 0) < 0 then
      raise exception 'PLACEMENT_OFFER_VALIDATION';
    end if;
  end if;

  if p_next_status = 'WITHDRAWN' then
    v_reason := nullif(btrim(coalesce(p_reason, '')), '');
    if v_reason is null then raise exception 'PLACEMENT_OFFER_REASON_REQUIRED'; end if;
  end if;

  update public.placement_offers set
    status            = p_next_status,
    published_at      = case when p_next_status = 'PUBLISHED' then now()      else published_at end,
    published_by      = case when p_next_status = 'PUBLISHED' then auth.uid() else published_by end,
    withdrawn_at      = case when p_next_status = 'WITHDRAWN' then now()      else withdrawn_at end,
    withdrawn_by      = case when p_next_status = 'WITHDRAWN' then auth.uid() else withdrawn_by end,
    withdrawal_reason = case when p_next_status = 'WITHDRAWN' then v_reason   else withdrawal_reason end,
    updated_by        = auth.uid()
  where id = p_id and institution_id = v_inst
  returning * into v_row;

  v_action := case p_next_status
    when 'READY_TO_PUBLISH' then 'PLACEMENT_OFFER_READY_TO_PUBLISH'
    when 'DRAFT'            then 'PLACEMENT_OFFER_REVERTED_TO_DRAFT'
    when 'PUBLISHED'        then 'PLACEMENT_OFFER_PUBLISHED'
    when 'WITHDRAWN'        then 'PLACEMENT_OFFER_WITHDRAWN'
    else 'PLACEMENT_OFFER_TRANSITIONED'
  end;

  perform public.placement_offer_write_audit(
    v_action, v_row.id, to_jsonb(v_before), to_jsonb(v_row), p_reason
  );
  return to_jsonb(v_row);
end;
$$;

-- Student: accept a PUBLISHED offer.
-- Derives student identity from auth.uid(); no p_student_id param.
-- Raises PLACEMENT_OFFER_DEADLINE_PASSED if acceptance_deadline is set and has elapsed.
create or replace function public.accept_own_placement_offer(
  p_offer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst    uuid;
  v_student uuid;
  v_before  public.placement_offers%rowtype;
  v_row     public.placement_offers%rowtype;
begin
  if auth.uid() is null then raise exception 'PLACEMENT_OFFER_UNAUTHENTICATED'; end if;
  if not public.current_app_user_is_active() then raise exception 'PLACEMENT_OFFER_INACTIVE'; end if;
  if not public.is_student() then raise exception 'PLACEMENT_OFFER_FORBIDDEN'; end if;
  if p_offer_id is null then raise exception 'PLACEMENT_OFFER_VALIDATION'; end if;

  v_inst := public.current_app_user_institution_id();
  select sp.id into v_student
  from public.student_profiles sp
  where sp.user_id = auth.uid() and sp.institution_id = v_inst;
  if v_student is null then raise exception 'PLACEMENT_OFFER_FORBIDDEN'; end if;

  select * into v_before
  from public.placement_offers o
  where o.id = p_offer_id and o.institution_id = v_inst and o.student_id = v_student
  for update;
  if not found then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;

  -- Lazy expiry: deadline correctness without a scheduler. EXPIRED != DECLINED.
  if v_before.acceptance_deadline is not null and now() > v_before.acceptance_deadline then
    if v_before.status = 'PUBLISHED' then
      update public.placement_offers set
        status = 'EXPIRED',
        updated_by = auth.uid()
      where id = p_offer_id and institution_id = v_inst
      returning * into v_row;
      perform public.placement_offer_write_audit(
        'PLACEMENT_OFFER_EXPIRED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), null
      );
    end if;
    raise exception 'PLACEMENT_OFFER_DEADLINE_PASSED';
  end if;
  if v_before.status <> 'PUBLISHED' then raise exception 'PLACEMENT_OFFER_NOT_PUBLISHED'; end if;

  update public.placement_offers set
    status              = 'ACCEPTED',
    student_decision_at = now(),
    updated_by          = auth.uid()
  where id = p_offer_id and institution_id = v_inst
  returning * into v_row;

  perform public.placement_offer_write_audit(
    'PLACEMENT_OFFER_ACCEPTED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), null
  );
  return to_jsonb(v_row);
end;
$$;

-- Student: decline a PUBLISHED offer.
-- Derives student identity from auth.uid(); no p_student_id param.
-- p_decline_reason_text required when p_decline_reason_code = 'OTHER'.
create or replace function public.decline_own_placement_offer(
  p_offer_id            uuid,
  p_decline_reason_code text,
  p_decline_reason_text text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst    uuid;
  v_student uuid;
  v_before  public.placement_offers%rowtype;
  v_row     public.placement_offers%rowtype;
  v_code    text;
  v_text    text;
begin
  if auth.uid() is null then raise exception 'PLACEMENT_OFFER_UNAUTHENTICATED'; end if;
  if not public.current_app_user_is_active() then raise exception 'PLACEMENT_OFFER_INACTIVE'; end if;
  if not public.is_student() then raise exception 'PLACEMENT_OFFER_FORBIDDEN'; end if;
  if p_offer_id is null then raise exception 'PLACEMENT_OFFER_VALIDATION'; end if;

  v_code := nullif(btrim(coalesce(p_decline_reason_code, '')), '');
  if v_code is null then raise exception 'PLACEMENT_OFFER_DECLINE_CODE_REQUIRED'; end if;
  if v_code not in ('ACCEPTED_ANOTHER_OFFER','COMPENSATION','LOCATION','ROLE_MISMATCH','HIGHER_STUDIES','PERSONAL_REASON','OTHER') then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;
  v_text := nullif(btrim(coalesce(p_decline_reason_text, '')), '');
  if v_code = 'OTHER' and v_text is null then
    raise exception 'PLACEMENT_OFFER_DECLINE_TEXT_REQUIRED';
  end if;

  v_inst := public.current_app_user_institution_id();
  select sp.id into v_student
  from public.student_profiles sp
  where sp.user_id = auth.uid() and sp.institution_id = v_inst;
  if v_student is null then raise exception 'PLACEMENT_OFFER_FORBIDDEN'; end if;

  select * into v_before
  from public.placement_offers o
  where o.id = p_offer_id and o.institution_id = v_inst and o.student_id = v_student
  for update;
  if not found then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;

  -- Lazy expiry: deadline correctness without a scheduler. EXPIRED != DECLINED.
  if v_before.acceptance_deadline is not null and now() > v_before.acceptance_deadline then
    if v_before.status = 'PUBLISHED' then
      update public.placement_offers set
        status = 'EXPIRED',
        updated_by = auth.uid()
      where id = p_offer_id and institution_id = v_inst
      returning * into v_row;
      perform public.placement_offer_write_audit(
        'PLACEMENT_OFFER_EXPIRED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), null
      );
    end if;
    raise exception 'PLACEMENT_OFFER_DEADLINE_PASSED';
  end if;
  if v_before.status <> 'PUBLISHED' then raise exception 'PLACEMENT_OFFER_NOT_PUBLISHED'; end if;

  update public.placement_offers set
    status              = 'DECLINED',
    decline_reason_code = v_code,
    decline_reason_text = v_text,
    student_decision_at = now(),
    updated_by          = auth.uid()
  where id = p_offer_id and institution_id = v_inst
  returning * into v_row;

  perform public.placement_offer_write_audit(
    'PLACEMENT_OFFER_DECLINED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), null
  );
  return to_jsonb(v_row);
end;
$$;

-- Admin: correct term fields on a PUBLISHED or ACCEPTED offer. Reason required.
-- Caller must supply all term fields; null clears the field (except offered_role and
-- employment_type, which fall back to the existing value if blank/null).
create or replace function public.correct_placement_offer(
  p_offer_id                  uuid,
  p_offered_role              text        default null,
  p_offered_location          text        default null,
  p_employment_type           text        default null,
  p_annual_ctc                numeric     default null,
  p_fixed_compensation        numeric     default null,
  p_variable_compensation     numeric     default null,
  p_stipend                   numeric     default null,
  p_offer_date                date        default null,
  p_acceptance_deadline       timestamptz default null,
  p_expected_joining_date     date        default null,
  p_offer_letter_reference    text        default null,
  p_staff_remarks             text        default null,
  p_reason                    text        default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst     uuid;
  v_before   public.placement_offers%rowtype;
  v_row      public.placement_offers%rowtype;
  v_reason   text;
  v_role     text;
  v_emp_type text;
begin
  v_inst := public.placement_offer_require_operator();
  if not public.is_placements_admin() then raise exception 'PLACEMENT_OFFER_FORBIDDEN_CORRECT'; end if;
  if p_offer_id is null then raise exception 'PLACEMENT_OFFER_VALIDATION'; end if;
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then raise exception 'PLACEMENT_OFFER_REASON_REQUIRED'; end if;

  select * into v_before
  from public.placement_offers o
  where o.id = p_offer_id and o.institution_id = v_inst
  for update;
  if not found then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;
  if v_before.status not in ('PUBLISHED','ACCEPTED') then
    raise exception 'PLACEMENT_OFFER_INVALID_TRANSITION';
  end if;

  v_role     := coalesce(nullif(btrim(coalesce(p_offered_role, '')), ''), v_before.offered_role);
  v_emp_type := coalesce(nullif(btrim(coalesce(p_employment_type, '')), ''), v_before.employment_type);

  if v_role is null or btrim(v_role) = '' then raise exception 'PLACEMENT_OFFER_ROLE_REQUIRED'; end if;
  if v_emp_type not in ('FULL_TIME','INTERNSHIP','INTERNSHIP_WITH_PPO','APPRENTICESHIP','CONTRACT','OTHER') then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;

  update public.placement_offers set
    offered_role          = v_role,
    offered_location      = nullif(btrim(coalesce(p_offered_location, '')), ''),
    employment_type       = v_emp_type,
    annual_ctc            = p_annual_ctc,
    fixed_compensation    = p_fixed_compensation,
    variable_compensation = p_variable_compensation,
    stipend               = p_stipend,
    offer_date            = p_offer_date,
    acceptance_deadline   = p_acceptance_deadline,
    expected_joining_date = p_expected_joining_date,
    offer_letter_reference = nullif(btrim(coalesce(p_offer_letter_reference, '')), ''),
    staff_remarks         = nullif(btrim(coalesce(p_staff_remarks, '')), ''),
    correction_reason     = v_reason,
    corrected_at          = now(),
    corrected_by          = auth.uid(),
    updated_by            = auth.uid()
  where id = p_offer_id and institution_id = v_inst
  returning * into v_row;

  perform public.placement_offer_write_audit(
    'PLACEMENT_OFFER_CORRECTED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), v_reason
  );
  return to_jsonb(v_row);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff reads
-- ---------------------------------------------------------------------------

-- Full operator projection for all offers in a drive (includes staff_remarks and all audit columns).
create or replace function public.list_placement_offers_for_drive(
  p_drive_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  v_inst := public.placement_offer_require_operator();
  if p_drive_id is null then raise exception 'PLACEMENT_OFFER_VALIDATION'; end if;
  if not exists (
    select 1 from public.placement_drives d
    where d.id = p_drive_id and d.institution_id = v_inst
  ) then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        o.id, o.final_selection_result_id, o.student_id, o.status,
        o.offered_role, o.offered_location, o.employment_type,
        o.currency, o.annual_ctc, o.fixed_compensation, o.variable_compensation, o.stipend,
        o.offer_date, o.acceptance_deadline, o.expected_joining_date, o.offer_letter_reference,
        o.decline_reason_code, o.decline_reason_text, o.student_decision_at,
        o.published_at, o.published_by,
        o.withdrawn_at, o.withdrawn_by, o.withdrawal_reason,
        o.correction_reason, o.corrected_at, o.corrected_by,
        o.staff_remarks,
        o.created_at, o.updated_at, o.created_by, o.updated_by,
        sp.register_number, sp.full_name,
        c.company_name,
        d.title as drive_title
      from public.placement_offers o
      join public.student_profiles sp
        on sp.id = o.student_id and sp.institution_id = o.institution_id
      join public.placement_drives d
        on d.id = o.drive_id and d.institution_id = o.institution_id
      join public.placement_companies c
        on c.id = o.company_id and c.institution_id = o.institution_id
      where o.drive_id = p_drive_id and o.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

-- Narrow identifier list (offer_id, student_id, status, register_number, full_name) for staff
-- dropdowns and cross-reference. Does NOT broaden student_profiles RLS.
create or replace function public.list_placement_offer_identifiers(
  p_drive_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  v_inst := public.placement_offer_require_operator();
  if p_drive_id is null then raise exception 'PLACEMENT_OFFER_VALIDATION'; end if;
  if not exists (
    select 1 from public.placement_drives d
    where d.id = p_drive_id and d.institution_id = v_inst
  ) then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        o.id as offer_id,
        o.student_id,
        o.status,
        sp.register_number,
        sp.full_name
      from public.placement_offers o
      join public.student_profiles sp
        on sp.id = o.student_id and sp.institution_id = o.institution_id
      where o.drive_id = p_drive_id and o.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Student-safe read
-- ---------------------------------------------------------------------------

-- Safe projection: excludes staff_remarks, correction_*, *_by actor columns, created_by.
-- Only surfaces status in (PUBLISHED, ACCEPTED, DECLINED, WITHDRAWN, EXPIRED).
create or replace function public.list_own_placement_offers()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst    uuid;
  v_student uuid;
begin
  if auth.uid() is null then raise exception 'PLACEMENT_OFFER_UNAUTHENTICATED'; end if;
  if not public.is_student() then raise exception 'PLACEMENT_OFFER_FORBIDDEN'; end if;
  v_inst := public.current_app_user_institution_id();
  select sp.id into v_student
  from public.student_profiles sp
  where sp.user_id = auth.uid() and sp.institution_id = v_inst;
  if v_student is null then return '[]'::jsonb; end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.published_at desc nulls last)
    from (
      select
        o.id,
        o.final_selection_result_id,
        o.drive_id,
        o.company_id,
        o.status,
        o.offered_role,
        o.offered_location,
        o.employment_type,
        o.currency,
        o.annual_ctc,
        o.fixed_compensation,
        o.variable_compensation,
        o.stipend,
        o.offer_date,
        o.acceptance_deadline,
        o.expected_joining_date,
        o.offer_letter_reference,
        o.decline_reason_code,
        o.decline_reason_text,
        o.student_decision_at,
        o.published_at,
        o.withdrawn_at,
        o.withdrawal_reason,
        c.company_name,
        d.title as drive_title
      from public.placement_offers o
      join public.placement_drives d
        on d.id = o.drive_id and d.institution_id = o.institution_id
      join public.placement_companies c
        on c.id = o.company_id and c.institution_id = o.institution_id
      where o.student_id = v_student
        and o.institution_id = v_inst
        and o.status in ('PUBLISHED','ACCEPTED','DECLINED','WITHDRAWN','EXPIRED')
    ) x
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Execute grants
-- ---------------------------------------------------------------------------

revoke all on function public.create_placement_offer(uuid, text, text, text, numeric, numeric, numeric, numeric, date, timestamptz, date, text, text)
  from public, anon;
grant execute on function public.create_placement_offer(uuid, text, text, text, numeric, numeric, numeric, numeric, date, timestamptz, date, text, text)
  to authenticated;

revoke all on function public.update_placement_offer_draft(uuid, text, text, text, numeric, numeric, numeric, numeric, date, timestamptz, date, text, text)
  from public, anon;
grant execute on function public.update_placement_offer_draft(uuid, text, text, text, numeric, numeric, numeric, numeric, date, timestamptz, date, text, text)
  to authenticated;

revoke all on function public.transition_placement_offer(uuid, text, text, text)
  from public, anon;
grant execute on function public.transition_placement_offer(uuid, text, text, text)
  to authenticated;

revoke all on function public.accept_own_placement_offer(uuid)
  from public, anon;
grant execute on function public.accept_own_placement_offer(uuid)
  to authenticated;

revoke all on function public.decline_own_placement_offer(uuid, text, text)
  from public, anon;
grant execute on function public.decline_own_placement_offer(uuid, text, text)
  to authenticated;

revoke all on function public.correct_placement_offer(uuid, text, text, text, numeric, numeric, numeric, numeric, date, timestamptz, date, text, text, text)
  from public, anon;
grant execute on function public.correct_placement_offer(uuid, text, text, text, numeric, numeric, numeric, numeric, date, timestamptz, date, text, text, text)
  to authenticated;

revoke all on function public.list_placement_offers_for_drive(uuid)
  from public, anon;
grant execute on function public.list_placement_offers_for_drive(uuid)
  to authenticated;

revoke all on function public.list_own_placement_offers()
  from public, anon;
grant execute on function public.list_own_placement_offers()
  to authenticated;

revoke all on function public.list_placement_offer_identifiers(uuid)
  from public, anon;
grant execute on function public.list_placement_offer_identifiers(uuid)
  to authenticated;

-- ISSM College OS
-- Placement Offers: staff-recorded accept/decline + disable student decision RPCs.
-- Additive. Does not delete offer/joining rows.
-- Local migration only — do not apply remotely in this task.

-- ---------------------------------------------------------------------------
-- Decision confirmation metadata (staff-recorded)
-- ---------------------------------------------------------------------------

alter table public.placement_offers
  add column if not exists decision_confirmation_source text,
  add column if not exists decision_confirmation_reference text,
  add column if not exists decision_notes text;

alter table public.placement_offers
  drop constraint if exists placement_offers_decision_confirmation_source_check;

alter table public.placement_offers
  add constraint placement_offers_decision_confirmation_source_check check (
    decision_confirmation_source is null
    or decision_confirmation_source in (
      'PHONE','WHATSAPP','EMAIL','IN_PERSON','COMPANY_CONFIRMATION','OTHER'
    )
  );

alter table public.placement_offers
  drop constraint if exists placement_offers_decision_confirmation_reference_len_check;

alter table public.placement_offers
  add constraint placement_offers_decision_confirmation_reference_len_check check (
    decision_confirmation_reference is null
    or char_length(decision_confirmation_reference) <= 500
  );

alter table public.placement_offers
  drop constraint if exists placement_offers_decision_notes_len_check;

alter table public.placement_offers
  add constraint placement_offers_decision_notes_len_check check (
    decision_notes is null or char_length(decision_notes) <= 2000
  );

comment on column public.placement_offers.decision_confirmation_source is
  'How Placement Admin confirmed the student/company decision (staff-recorded).';
comment on column public.placement_offers.decision_confirmation_reference is
  'Optional reference for the confirmation channel (call id, email subject, etc.).';
comment on column public.placement_offers.decision_notes is
  'Optional staff notes captured when recording accept/decline.';

-- ---------------------------------------------------------------------------
-- Retire student accept/decline RPCs (keep signatures; always forbid)
-- ---------------------------------------------------------------------------

create or replace function public.accept_own_placement_offer(
  p_offer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'PLACEMENT_OFFER_UNAUTHENTICATED'; end if;
  raise exception 'PLACEMENT_OFFER_STUDENT_DECISION_DISABLED';
end;
$$;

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
begin
  if auth.uid() is null then raise exception 'PLACEMENT_OFFER_UNAUTHENTICATED'; end if;
  raise exception 'PLACEMENT_OFFER_STUDENT_DECISION_DISABLED';
end;
$$;

revoke all on function public.accept_own_placement_offer(uuid) from public, anon;
revoke all on function public.decline_own_placement_offer(uuid, text, text) from public, anon;
-- Keep EXECUTE for authenticated so existing clients get a controlled FORBIDDEN error,
-- not a missing-function/permission leak. Body always raises STUDENT_DECISION_DISABLED.
grant execute on function public.accept_own_placement_offer(uuid) to authenticated;
grant execute on function public.decline_own_placement_offer(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Staff-recorded decision (Placement Admin / is_placements_admin only)
-- ---------------------------------------------------------------------------

create or replace function public.record_placement_offer_decision(
  p_offer_id uuid,
  p_decision text,
  p_decision_date date default null,
  p_confirmation_source text default null,
  p_confirmation_reference text default null,
  p_decision_notes text default null,
  p_decline_reason_code text default null,
  p_decline_reason_text text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_offers%rowtype;
  v_row public.placement_offers%rowtype;
  v_decision text;
  v_source text;
  v_ref text;
  v_notes text;
  v_code text;
  v_text text;
  v_decision_at timestamptz;
begin
  v_inst := public.placement_offer_require_operator();
  if not public.is_placements_admin() then
    raise exception 'PLACEMENT_OFFER_FORBIDDEN_DECISION';
  end if;
  if p_offer_id is null then raise exception 'PLACEMENT_OFFER_VALIDATION'; end if;

  v_decision := upper(nullif(btrim(coalesce(p_decision, '')), ''));
  if v_decision is null or v_decision not in ('ACCEPTED','DECLINED') then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;

  v_source := upper(nullif(btrim(coalesce(p_confirmation_source, '')), ''));
  if v_source is null then raise exception 'PLACEMENT_OFFER_CONFIRMATION_SOURCE_REQUIRED'; end if;
  if v_source not in ('PHONE','WHATSAPP','EMAIL','IN_PERSON','COMPANY_CONFIRMATION','OTHER') then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;

  v_ref := nullif(btrim(coalesce(p_confirmation_reference, '')), '');
  if v_ref is not null and char_length(v_ref) > 500 then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;

  v_notes := nullif(btrim(coalesce(p_decision_notes, '')), '');
  if v_notes is not null and char_length(v_notes) > 2000 then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;

  if v_decision = 'DECLINED' then
    v_code := nullif(btrim(coalesce(p_decline_reason_code, '')), '');
    if v_code is null then raise exception 'PLACEMENT_OFFER_DECLINE_CODE_REQUIRED'; end if;
    if v_code not in (
      'ACCEPTED_ANOTHER_OFFER','COMPENSATION','LOCATION','ROLE_MISMATCH',
      'HIGHER_STUDIES','PERSONAL_REASON','OTHER'
    ) then
      raise exception 'PLACEMENT_OFFER_VALIDATION';
    end if;
    v_text := nullif(btrim(coalesce(p_decline_reason_text, '')), '');
    if v_code = 'OTHER' and v_text is null then
      raise exception 'PLACEMENT_OFFER_DECLINE_TEXT_REQUIRED';
    end if;
  else
    v_code := null;
    v_text := null;
  end if;

  select * into v_before
  from public.placement_offers o
  where o.id = p_offer_id and o.institution_id = v_inst
  for update;
  if not found then raise exception 'PLACEMENT_OFFER_NOT_FOUND'; end if;

  -- Lazy expiry for published offers past deadline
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
      v_before := v_row;
    end if;
    if v_before.status = 'EXPIRED' then
      raise exception 'PLACEMENT_OFFER_DEADLINE_PASSED';
    end if;
  end if;

  if v_before.status <> 'PUBLISHED' then
    raise exception 'PLACEMENT_OFFER_NOT_PUBLISHED';
  end if;

  v_decision_at := case
    when p_decision_date is null then now()
    else (p_decision_date::timestamp + time '12:00') at time zone 'Asia/Kolkata'
  end;

  update public.placement_offers set
    status = v_decision,
    decline_reason_code = v_code,
    decline_reason_text = v_text,
    student_decision_at = v_decision_at,
    decision_confirmation_source = v_source,
    decision_confirmation_reference = v_ref,
    decision_notes = v_notes,
    updated_by = auth.uid()
  where id = p_offer_id and institution_id = v_inst
  returning * into v_row;

  perform public.placement_offer_write_audit(
    case when v_decision = 'ACCEPTED' then 'PLACEMENT_OFFER_ACCEPTED' else 'PLACEMENT_OFFER_DECLINED' end,
    v_row.id,
    to_jsonb(v_before),
    to_jsonb(v_row),
    coalesce(v_notes, v_ref)
  );

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.record_placement_offer_decision(
  uuid, text, date, text, text, text, text, text
) from public, anon;
grant execute on function public.record_placement_offer_decision(
  uuid, text, date, text, text, text, text, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- Institution-scoped Offers & Joining board (published-cleared + optional draft prep)
-- ---------------------------------------------------------------------------

create or replace function public.list_placement_offers_joining_board(
  p_include_draft_cleared boolean default false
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

  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.full_name, x.company_name, x.drive_title)
    from (
      select
        r.id as final_selection_result_id,
        r.student_id,
        r.drive_id,
        r.status as final_result_status,
        h.status as final_selection_header_status,
        h.status in ('PUBLISHED','CLOSED') as is_actionable,
        d.company_id,
        c.company_name,
        d.title as drive_title,
        coalesce(nullif(btrim(r.selected_role), ''), d.title) as hiring_role,
        sp.register_number,
        sp.full_name,
        q.campus,
        q.specialization,
        o.id as offer_id,
        o.status as offer_status,
        o.offered_role,
        o.offered_location,
        o.employment_type,
        o.annual_ctc,
        o.fixed_compensation,
        o.variable_compensation,
        o.stipend,
        o.offer_date,
        o.acceptance_deadline,
        o.expected_joining_date,
        o.offer_letter_reference,
        o.staff_remarks,
        o.student_decision_at,
        o.decline_reason_code,
        o.decline_reason_text,
        o.decision_confirmation_source,
        o.decision_confirmation_reference,
        o.decision_notes,
        o.published_at,
        j.id as joining_id,
        j.status as joining_status,
        j.actual_joining_date,
        j.joining_reference,
        j.remarks as joining_remarks,
        j.not_joined_reason,
        j.not_joined_reason_text,
        j.finalized_at
      from public.placement_final_selection_results r
      join public.placement_final_selections h
        on h.id = r.final_selection_id
       and h.institution_id = r.institution_id
      join public.placement_drives d
        on d.id = r.drive_id
       and d.institution_id = r.institution_id
      join public.placement_companies c
        on c.id = d.company_id
       and c.institution_id = r.institution_id
      join public.student_profiles sp
        on sp.id = r.student_id
       and sp.institution_id = r.institution_id
      left join public.placement_student_qualifications q
        on q.student_id = r.student_id
       and q.institution_id = r.institution_id
      left join public.placement_offers o
        on o.final_selection_result_id = r.id
       and o.institution_id = r.institution_id
      left join public.placement_joinings j
        on j.offer_id = o.id
       and j.institution_id = r.institution_id
      where r.institution_id = v_inst
        and r.status = 'SELECTED'
        and (
          h.status in ('PUBLISHED','CLOSED')
          or (p_include_draft_cleared and h.status in ('DRAFT','RESULTS_DRAFT'))
        )
    ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_placement_offers_joining_board(boolean)
  from public, anon;
grant execute on function public.list_placement_offers_joining_board(boolean)
  to authenticated;

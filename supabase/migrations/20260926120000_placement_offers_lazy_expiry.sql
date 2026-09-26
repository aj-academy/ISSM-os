-- ISSM College OS
-- Placement Phase 10 follow-up: durable lazy expiry (additive)
--
-- Problem: accept/decline set EXPIRED then RAISE in the same transaction, so the
-- EXPIRED update rolled back. Deadline rejection still worked; EXPIRED row did not.
--
-- Fix:
-- 1) expire_placement_offer_if_due(p_offer_id) — commits EXPIRED when due (no raise)
-- 2) accept/decline call deadline check; if still PUBLISHED past deadline, expire
--    cannot persist with RAISE — so they require prior expire OR reject while
--    still PUBLISHED with DEADLINE_PASSED (unchanged). Service should call expire first.
-- 3) list_own_placement_offers projects effective EXPIRED for PUBLISHED past deadline
--    so student reads stay correct even before an expire mutation runs.

create or replace function public.expire_placement_offer_if_due(p_offer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_before public.placement_offers%rowtype;
  v_row public.placement_offers%rowtype;
  v_student uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_OFFER_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_OFFER_INACTIVE';
  end if;
  if p_offer_id is null then
    raise exception 'PLACEMENT_OFFER_VALIDATION';
  end if;

  v_inst := public.current_app_user_institution_id();

  if public.is_placement_operator() then
    select * into v_before
    from public.placement_offers o
    where o.id = p_offer_id and o.institution_id = v_inst
    for update;
  elsif public.is_student() then
    select sp.id into v_student
    from public.student_profiles sp
    where sp.user_id = auth.uid() and sp.institution_id = v_inst;
    if v_student is null then
      raise exception 'PLACEMENT_OFFER_FORBIDDEN';
    end if;
    select * into v_before
    from public.placement_offers o
    where o.id = p_offer_id and o.institution_id = v_inst and o.student_id = v_student
    for update;
  else
    raise exception 'PLACEMENT_OFFER_FORBIDDEN';
  end if;

  if not found then
    raise exception 'PLACEMENT_OFFER_NOT_FOUND';
  end if;

  if v_before.status = 'EXPIRED' then
    return to_jsonb(v_before);
  end if;

  if v_before.status = 'PUBLISHED'
     and v_before.acceptance_deadline is not null
     and now() > v_before.acceptance_deadline then
    update public.placement_offers set
      status = 'EXPIRED',
      updated_by = auth.uid()
    where id = p_offer_id and institution_id = v_inst
    returning * into v_row;
    perform public.placement_offer_write_audit(
      'PLACEMENT_OFFER_EXPIRED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), null
    );
    return to_jsonb(v_row);
  end if;

  return to_jsonb(v_before);
end;
$$;

revoke all on function public.expire_placement_offer_if_due(uuid) from public, anon;
grant execute on function public.expire_placement_offer_if_due(uuid) to authenticated;

-- Accept: remove in-function EXPIRED update before RAISE (it never persisted).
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

  if v_before.status = 'EXPIRED'
     or (v_before.acceptance_deadline is not null and now() > v_before.acceptance_deadline) then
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

  if v_before.status = 'EXPIRED'
     or (v_before.acceptance_deadline is not null and now() > v_before.acceptance_deadline) then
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
        case
          when o.status = 'PUBLISHED'
           and o.acceptance_deadline is not null
           and now() > o.acceptance_deadline
          then 'EXPIRED'
          else o.status
        end as status,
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

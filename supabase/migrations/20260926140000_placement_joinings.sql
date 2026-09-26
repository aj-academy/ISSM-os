-- ISSM College OS
-- Placement Phase 11: Joining & Closure (backend only)
-- Additive only. Does not modify P10 table definitions. Does not modify P10 migrations.
-- Mutations exclusively via SECURITY DEFINER RPCs.
--
-- Source authority: placement_offers (status = ACCEPTED)
-- Student projection: list_own_placement_joinings() — excludes staff-only actors, correction_*
-- Staff read: list_placement_joinings_for_drive(p_drive_id)
--
-- CRITICAL P10 guard: CREATE OR REPLACE transition_placement_offer adds a check
--   that blocks ACCEPTED→WITHDRAWN when any placement_joinings row exists for that offer.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table public.placement_joinings (
  id                    uuid          primary key default gen_random_uuid(),
  institution_id        uuid          not null references public.institutions (id) on delete restrict,
  offer_id              uuid          not null references public.placement_offers (id) on delete restrict,
  drive_id              uuid          not null,
  company_id            uuid          not null,
  student_id            uuid          not null references public.student_profiles (id) on delete restrict,
  status                text          not null default 'AWAITING_JOINING',
  employee_id           text,
  joining_reference     text,
  remarks               text,
  actual_joining_date   date,
  not_joined_reason     text,
  not_joined_reason_text text,
  finalized_at          timestamptz,
  finalized_by          uuid          references public.users (id) on delete restrict,
  correction_reason     text,
  corrected_at          timestamptz,
  corrected_by          uuid          references public.users (id) on delete restrict,
  created_at            timestamptz   not null default now(),
  updated_at            timestamptz   not null default now(),
  created_by            uuid          references public.users (id) on delete restrict,
  updated_by            uuid          references public.users (id) on delete restrict,

  constraint placement_joinings_offer_uidx unique (offer_id),
  constraint placement_joinings_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,

  constraint placement_joinings_status_check check (
    status in ('AWAITING_JOINING','JOINED','NOT_JOINED')
  ),
  constraint placement_joinings_not_joined_reason_check check (
    not_joined_reason is null
    or not_joined_reason in (
      'STUDENT_WITHDREW','COMPANY_WITHDREW','DID_NOT_REPORT',
      'JOINING_DATE_LAPSED','HIGHER_STUDIES','ACCEPTED_ANOTHER_OPPORTUNITY',
      'PERSONAL_REASON','OTHER'
    )
  ),
  constraint placement_joinings_employee_id_len_check check (
    employee_id is null or char_length(employee_id) <= 160
  ),
  constraint placement_joinings_joining_reference_len_check check (
    joining_reference is null or char_length(joining_reference) <= 500
  ),
  constraint placement_joinings_remarks_len_check check (
    remarks is null or char_length(remarks) <= 4000
  ),
  constraint placement_joinings_not_joined_reason_text_len_check check (
    not_joined_reason_text is null or char_length(not_joined_reason_text) <= 1000
  ),
  constraint placement_joinings_correction_reason_len_check check (
    correction_reason is null or char_length(correction_reason) <= 500
  ),

  -- AWAITING_JOINING: no actual_joining_date, no not_joined_*, finalized null
  constraint placement_joinings_awaiting_fields_check check (
    status <> 'AWAITING_JOINING'
    or (
      actual_joining_date is null
      and not_joined_reason is null
      and not_joined_reason_text is null
      and finalized_at is null
      and finalized_by is null
    )
  ),
  -- JOINED: actual_joining_date required; not_joined_* NULL; finalized required
  constraint placement_joinings_joined_fields_check check (
    status <> 'JOINED'
    or (
      actual_joining_date is not null
      and not_joined_reason is null
      and not_joined_reason_text is null
      and finalized_at is not null
      and finalized_by is not null
    )
  ),
  -- NOT_JOINED: not_joined_reason required; OTHER requires text; actual_joining_date NULL; finalized required
  constraint placement_joinings_not_joined_fields_check check (
    status <> 'NOT_JOINED'
    or (
      not_joined_reason is not null
      and actual_joining_date is null
      and finalized_at is not null
      and finalized_by is not null
      and (not_joined_reason <> 'OTHER' or not_joined_reason_text is not null)
    )
  ),
  -- correction fields are all-or-nothing
  constraint placement_joinings_correction_fields_check check (
    (correction_reason is null and corrected_at is null and corrected_by is null)
    or (correction_reason is not null and corrected_at is not null and corrected_by is not null)
  )
);

create index placement_joinings_institution_drive_idx
  on public.placement_joinings (institution_id, drive_id);
create index placement_joinings_institution_student_idx
  on public.placement_joinings (institution_id, student_id);
create index placement_joinings_institution_status_idx
  on public.placement_joinings (institution_id, status);

comment on table public.placement_joinings is
  'Phase 11 placement joining record per ACCEPTED offer. One joining per offer (unique on offer_id).';

create trigger placement_joinings_set_updated_at
  before update on public.placement_joinings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Privileges + RLS
-- ---------------------------------------------------------------------------

revoke all on table public.placement_joinings from public, anon, authenticated;
grant select on table public.placement_joinings to authenticated;

alter table public.placement_joinings enable row level security;
alter table public.placement_joinings force row level security;

create policy placement_joinings_select_operator
  on public.placement_joinings for select to authenticated
  using (
    public.current_app_user_is_active()
    and public.is_placement_operator()
    and institution_id = public.current_app_user_institution_id()
  );

create policy placement_joinings_select_own_student
  on public.placement_joinings for select to authenticated
  using (
    public.current_app_user_is_active()
    and public.is_student()
    and student_id = (
      select sp.id from public.student_profiles sp
      where sp.user_id = auth.uid()
        and sp.institution_id = public.current_app_user_institution_id()
      limit 1
    )
  );

-- ---------------------------------------------------------------------------
-- Audit helper (internal — revoked from all roles)
-- ---------------------------------------------------------------------------

create or replace function public.placement_joining_write_audit(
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
    'PLACEMENT_JOINING',
    p_entity_id,
    p_before,
    p_after,
    nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('source', 'placement_joining_rpc')
  );
end;
$$;

revoke all on function public.placement_joining_write_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Guard helper (internal — revoked from all roles)
-- ---------------------------------------------------------------------------

create or replace function public.placement_joining_require_operator()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_JOINING_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_JOINING_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_JOINING_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_JOINING_VALIDATION';
  end if;
  return v_inst;
end;
$$;

revoke all on function public.placement_joining_require_operator()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Mutations
-- ---------------------------------------------------------------------------

-- Create a joining record from an ACCEPTED offer.
create or replace function public.create_placement_joining(
  p_offer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst   uuid;
  v_offer  public.placement_offers%rowtype;
  v_row    public.placement_joinings%rowtype;
begin
  v_inst := public.placement_joining_require_operator();
  if p_offer_id is null then
    raise exception 'PLACEMENT_JOINING_VALIDATION';
  end if;

  select * into v_offer
  from public.placement_offers o
  where o.id = p_offer_id and o.institution_id = v_inst
  for share;
  if not found then
    raise exception 'PLACEMENT_JOINING_OFFER_NOT_FOUND';
  end if;
  if v_offer.status <> 'ACCEPTED' then
    raise exception 'PLACEMENT_JOINING_OFFER_NOT_ACCEPTED';
  end if;

  begin
    insert into public.placement_joinings (
      institution_id, offer_id, drive_id, company_id, student_id,
      status, created_by, updated_by
    ) values (
      v_inst, p_offer_id,
      v_offer.drive_id, v_offer.company_id, v_offer.student_id,
      'AWAITING_JOINING', auth.uid(), auth.uid()
    )
    returning * into v_row;
  exception
    when unique_violation     then raise exception 'PLACEMENT_JOINING_DUPLICATE';
    when check_violation      then raise exception 'PLACEMENT_JOINING_VALIDATION';
    when foreign_key_violation then raise exception 'PLACEMENT_JOINING_OFFER_NOT_FOUND';
  end;

  perform public.placement_joining_write_audit(
    'PLACEMENT_JOINING_CREATED', v_row.id, null, to_jsonb(v_row), null
  );
  return to_jsonb(v_row);
end;
$$;

-- Update AWAITING_JOINING fields (coordinator). Does NOT set actual_joining_date.
create or replace function public.update_placement_joining_awaiting(
  p_joining_id        uuid,
  p_employee_id       text default null,
  p_joining_reference text default null,
  p_remarks           text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst   uuid;
  v_before public.placement_joinings%rowtype;
  v_row    public.placement_joinings%rowtype;
begin
  v_inst := public.placement_joining_require_operator();
  if p_joining_id is null then raise exception 'PLACEMENT_JOINING_VALIDATION'; end if;

  select * into v_before
  from public.placement_joinings j
  where j.id = p_joining_id and j.institution_id = v_inst
  for update;
  if not found then raise exception 'PLACEMENT_JOINING_NOT_FOUND'; end if;
  if v_before.status <> 'AWAITING_JOINING' then
    raise exception 'PLACEMENT_JOINING_NOT_AWAITING';
  end if;

  update public.placement_joinings set
    employee_id       = nullif(btrim(coalesce(p_employee_id, '')), ''),
    joining_reference = nullif(btrim(coalesce(p_joining_reference, '')), ''),
    remarks           = nullif(btrim(coalesce(p_remarks, '')), ''),
    updated_by        = auth.uid()
  where id = p_joining_id and institution_id = v_inst
  returning * into v_row;

  perform public.placement_joining_write_audit(
    'PLACEMENT_JOINING_AWAITING_UPDATED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), null
  );
  return to_jsonb(v_row);
end;
$$;

-- Finalize as JOINED — Head only.
create or replace function public.finalize_placement_joining_joined(
  p_joining_id          uuid,
  p_actual_joining_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst   uuid;
  v_before public.placement_joinings%rowtype;
  v_row    public.placement_joinings%rowtype;
begin
  v_inst := public.placement_joining_require_operator();
  if not public.is_placements_admin() then
    raise exception 'PLACEMENT_JOINING_FORBIDDEN_FINALIZE';
  end if;
  if p_joining_id is null then raise exception 'PLACEMENT_JOINING_VALIDATION'; end if;
  if p_actual_joining_date is null then raise exception 'PLACEMENT_JOINING_DATE_REQUIRED'; end if;

  select * into v_before
  from public.placement_joinings j
  where j.id = p_joining_id and j.institution_id = v_inst
  for update;
  if not found then raise exception 'PLACEMENT_JOINING_NOT_FOUND'; end if;
  if v_before.status <> 'AWAITING_JOINING' then
    raise exception 'PLACEMENT_JOINING_NOT_AWAITING';
  end if;

  update public.placement_joinings set
    status              = 'JOINED',
    actual_joining_date = p_actual_joining_date,
    finalized_at        = now(),
    finalized_by        = auth.uid(),
    updated_by          = auth.uid()
  where id = p_joining_id and institution_id = v_inst
  returning * into v_row;

  perform public.placement_joining_write_audit(
    'PLACEMENT_JOINING_FINALIZED_JOINED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), null
  );
  return to_jsonb(v_row);
end;
$$;

-- Finalize as NOT_JOINED — Head only.
create or replace function public.finalize_placement_joining_not_joined(
  p_joining_id             uuid,
  p_not_joined_reason      text,
  p_not_joined_reason_text text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst   uuid;
  v_before public.placement_joinings%rowtype;
  v_row    public.placement_joinings%rowtype;
  v_reason text;
  v_text   text;
begin
  v_inst := public.placement_joining_require_operator();
  if not public.is_placements_admin() then
    raise exception 'PLACEMENT_JOINING_FORBIDDEN_FINALIZE';
  end if;
  if p_joining_id is null then raise exception 'PLACEMENT_JOINING_VALIDATION'; end if;

  v_reason := nullif(btrim(coalesce(p_not_joined_reason, '')), '');
  if v_reason is null then raise exception 'PLACEMENT_JOINING_REASON_REQUIRED'; end if;
  if v_reason not in (
    'STUDENT_WITHDREW','COMPANY_WITHDREW','DID_NOT_REPORT',
    'JOINING_DATE_LAPSED','HIGHER_STUDIES','ACCEPTED_ANOTHER_OPPORTUNITY',
    'PERSONAL_REASON','OTHER'
  ) then raise exception 'PLACEMENT_JOINING_VALIDATION'; end if;

  v_text := nullif(btrim(coalesce(p_not_joined_reason_text, '')), '');
  if v_reason = 'OTHER' and v_text is null then
    raise exception 'PLACEMENT_JOINING_REASON_TEXT_REQUIRED';
  end if;

  select * into v_before
  from public.placement_joinings j
  where j.id = p_joining_id and j.institution_id = v_inst
  for update;
  if not found then raise exception 'PLACEMENT_JOINING_NOT_FOUND'; end if;
  if v_before.status <> 'AWAITING_JOINING' then
    raise exception 'PLACEMENT_JOINING_NOT_AWAITING';
  end if;

  update public.placement_joinings set
    status                 = 'NOT_JOINED',
    not_joined_reason      = v_reason,
    not_joined_reason_text = v_text,
    actual_joining_date    = null,
    finalized_at           = now(),
    finalized_by           = auth.uid(),
    updated_by             = auth.uid()
  where id = p_joining_id and institution_id = v_inst
  returning * into v_row;

  perform public.placement_joining_write_audit(
    'PLACEMENT_JOINING_FINALIZED_NOT_JOINED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), null
  );
  return to_jsonb(v_row);
end;
$$;

-- Correct a finalized joining — Head only. Reason required.
-- Supports JOINED↔NOT_JOINED transitions and detail corrections.
create or replace function public.correct_placement_joining(
  p_joining_id             uuid,
  p_status                 text,
  p_actual_joining_date    date        default null,
  p_employee_id            text        default null,
  p_joining_reference      text        default null,
  p_remarks                text        default null,
  p_not_joined_reason      text        default null,
  p_not_joined_reason_text text        default null,
  p_reason                 text        default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst     uuid;
  v_before   public.placement_joinings%rowtype;
  v_row      public.placement_joinings%rowtype;
  v_reason   text;
  v_status   text;
  v_nj_reason text;
  v_nj_text  text;
begin
  v_inst := public.placement_joining_require_operator();
  if not public.is_placements_admin() then
    raise exception 'PLACEMENT_JOINING_FORBIDDEN_CORRECT';
  end if;
  if p_joining_id is null then raise exception 'PLACEMENT_JOINING_VALIDATION'; end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then raise exception 'PLACEMENT_JOINING_CORRECTION_REASON_REQUIRED'; end if;

  v_status := nullif(btrim(coalesce(p_status, '')), '');
  if v_status is null or v_status not in ('JOINED','NOT_JOINED') then
    raise exception 'PLACEMENT_JOINING_VALIDATION';
  end if;

  select * into v_before
  from public.placement_joinings j
  where j.id = p_joining_id and j.institution_id = v_inst
  for update;
  if not found then raise exception 'PLACEMENT_JOINING_NOT_FOUND'; end if;
  if v_before.status not in ('JOINED','NOT_JOINED') then
    raise exception 'PLACEMENT_JOINING_NOT_FINALIZED';
  end if;

  if v_status = 'JOINED' then
    if p_actual_joining_date is null then
      raise exception 'PLACEMENT_JOINING_DATE_REQUIRED';
    end if;
    update public.placement_joinings set
      status                 = 'JOINED',
      actual_joining_date    = p_actual_joining_date,
      not_joined_reason      = null,
      not_joined_reason_text = null,
      employee_id            = nullif(btrim(coalesce(p_employee_id, '')), ''),
      joining_reference      = nullif(btrim(coalesce(p_joining_reference, '')), ''),
      remarks                = nullif(btrim(coalesce(p_remarks, '')), ''),
      correction_reason      = v_reason,
      corrected_at           = now(),
      corrected_by           = auth.uid(),
      finalized_at           = now(),
      finalized_by           = auth.uid(),
      updated_by             = auth.uid()
    where id = p_joining_id and institution_id = v_inst
    returning * into v_row;
  else
    v_nj_reason := nullif(btrim(coalesce(p_not_joined_reason, '')), '');
    if v_nj_reason is null then raise exception 'PLACEMENT_JOINING_REASON_REQUIRED'; end if;
    if v_nj_reason not in (
      'STUDENT_WITHDREW','COMPANY_WITHDREW','DID_NOT_REPORT',
      'JOINING_DATE_LAPSED','HIGHER_STUDIES','ACCEPTED_ANOTHER_OPPORTUNITY',
      'PERSONAL_REASON','OTHER'
    ) then raise exception 'PLACEMENT_JOINING_VALIDATION'; end if;

    v_nj_text := nullif(btrim(coalesce(p_not_joined_reason_text, '')), '');
    if v_nj_reason = 'OTHER' and v_nj_text is null then
      raise exception 'PLACEMENT_JOINING_REASON_TEXT_REQUIRED';
    end if;

    update public.placement_joinings set
      status                 = 'NOT_JOINED',
      actual_joining_date    = null,
      not_joined_reason      = v_nj_reason,
      not_joined_reason_text = v_nj_text,
      employee_id            = nullif(btrim(coalesce(p_employee_id, '')), ''),
      joining_reference      = nullif(btrim(coalesce(p_joining_reference, '')), ''),
      remarks                = nullif(btrim(coalesce(p_remarks, '')), ''),
      correction_reason      = v_reason,
      corrected_at           = now(),
      corrected_by           = auth.uid(),
      finalized_at           = now(),
      finalized_by           = auth.uid(),
      updated_by             = auth.uid()
    where id = p_joining_id and institution_id = v_inst
    returning * into v_row;
  end if;

  perform public.placement_joining_write_audit(
    'PLACEMENT_JOINING_CORRECTED', v_row.id, to_jsonb(v_before), to_jsonb(v_row), v_reason
  );
  return to_jsonb(v_row);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff reads
-- ---------------------------------------------------------------------------

create or replace function public.list_placement_joinings_for_drive(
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
  v_inst := public.placement_joining_require_operator();
  if p_drive_id is null then raise exception 'PLACEMENT_JOINING_VALIDATION'; end if;
  if not exists (
    select 1 from public.placement_drives d
    where d.id = p_drive_id and d.institution_id = v_inst
  ) then raise exception 'PLACEMENT_JOINING_NOT_FOUND'; end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        j.id, j.offer_id, j.student_id, j.status,
        j.employee_id, j.joining_reference, j.remarks,
        j.actual_joining_date,
        j.not_joined_reason, j.not_joined_reason_text,
        j.finalized_at, j.finalized_by,
        j.correction_reason, j.corrected_at, j.corrected_by,
        j.created_at, j.updated_at, j.created_by, j.updated_by,
        o.expected_joining_date,
        sp.register_number, sp.full_name,
        c.company_name,
        d.title as drive_title
      from public.placement_joinings j
      join public.placement_offers o
        on o.id = j.offer_id and o.institution_id = j.institution_id
      join public.student_profiles sp
        on sp.id = j.student_id and sp.institution_id = j.institution_id
      join public.placement_drives d
        on d.id = j.drive_id and d.institution_id = j.institution_id
      join public.placement_companies c
        on c.id = j.company_id and c.institution_id = j.institution_id
      where j.drive_id = p_drive_id and j.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Student-safe read
-- ---------------------------------------------------------------------------

create or replace function public.list_own_placement_joinings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst    uuid;
  v_student uuid;
begin
  if auth.uid() is null then raise exception 'PLACEMENT_JOINING_UNAUTHENTICATED'; end if;
  if not public.is_student() then raise exception 'PLACEMENT_JOINING_FORBIDDEN'; end if;
  v_inst := public.current_app_user_institution_id();
  select sp.id into v_student
  from public.student_profiles sp
  where sp.user_id = auth.uid() and sp.institution_id = v_inst;
  if v_student is null then return '[]'::jsonb; end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.created_at desc)
    from (
      select
        j.id,
        j.offer_id,
        j.drive_id,
        j.company_id,
        j.status,
        j.actual_joining_date,
        j.not_joined_reason,
        j.not_joined_reason_text,
        j.employee_id,
        j.joining_reference,
        j.created_at,
        j.updated_at,
        o.expected_joining_date,
        c.company_name,
        d.title as drive_title
      from public.placement_joinings j
      join public.placement_offers o
        on o.id = j.offer_id and o.institution_id = j.institution_id
      join public.placement_drives d
        on d.id = j.drive_id and d.institution_id = j.institution_id
      join public.placement_companies c
        on c.id = j.company_id and c.institution_id = j.institution_id
      where j.student_id = v_student
        and j.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- CRITICAL P10 guard: ADDITIVE CREATE OR REPLACE of transition_placement_offer
-- Blocks ACCEPTED→WITHDRAWN when ANY placement_joinings row exists for that offer.
-- Full function body reproduced from P10 base (20260922140000) — no other changes.
-- ---------------------------------------------------------------------------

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

  -- P11 guard: block ACCEPTED→WITHDRAWN if a joining record exists
  if p_expected_status = 'ACCEPTED' and p_next_status = 'WITHDRAWN' then
    if exists (select 1 from public.placement_joinings where offer_id = p_id) then
      raise exception 'PLACEMENT_OFFER_JOINING_EXISTS';
    end if;
  end if;

  if p_next_status = 'PUBLISHED' then
    perform public.placement_offer_assert_selected_source(
      v_before.final_selection_result_id, v_inst
    );
    if btrim(coalesce(v_before.offered_role, '')) = '' then
      raise exception 'PLACEMENT_OFFER_ROLE_REQUIRED';
    end if;
    if v_before.employment_type not in ('FULL_TIME','INTERNSHIP','INTERNSHIP_WITH_PPO','APPRENTICESHIP','CONTRACT','OTHER') then
      raise exception 'PLACEMENT_OFFER_VALIDATION';
    end if;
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

-- ---------------------------------------------------------------------------
-- Execute grants
-- ---------------------------------------------------------------------------

revoke all on function public.create_placement_joining(uuid)
  from public, anon;
grant execute on function public.create_placement_joining(uuid)
  to authenticated;

revoke all on function public.update_placement_joining_awaiting(uuid, text, text, text)
  from public, anon;
grant execute on function public.update_placement_joining_awaiting(uuid, text, text, text)
  to authenticated;

revoke all on function public.finalize_placement_joining_joined(uuid, date)
  from public, anon;
grant execute on function public.finalize_placement_joining_joined(uuid, date)
  to authenticated;

revoke all on function public.finalize_placement_joining_not_joined(uuid, text, text)
  from public, anon;
grant execute on function public.finalize_placement_joining_not_joined(uuid, text, text)
  to authenticated;

revoke all on function public.correct_placement_joining(uuid, text, date, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.correct_placement_joining(uuid, text, date, text, text, text, text, text, text)
  to authenticated;

revoke all on function public.list_placement_joinings_for_drive(uuid)
  from public, anon;
grant execute on function public.list_placement_joinings_for_drive(uuid)
  to authenticated;

revoke all on function public.list_own_placement_joinings()
  from public, anon;
grant execute on function public.list_own_placement_joinings()
  to authenticated;

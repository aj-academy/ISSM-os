-- Phase 3B: complete a campus transfer and keep placement history.
-- Does not edit applied migrations. Does not change current_campus_id.
-- Cancellation stays in the status check and is not implemented here.
-- Legacy ISSM placement registrations and offers are stamped with that
-- institution's ACTIVE ALU campus before the immutability trigger. Other
-- tenants are left null. The stamp does not read awarding university or
-- the student's current campus.
--
-- Snapshot design (12 placement activity tables):
-- DIRECT campus_id + campus_code:
--   placement_registrations — no parent in this set.
--   placement_offers — final_selection_result_id is required, but that chain
--     does not require a registration (selection source may be COMPANY_SHORTLIST
--     and source_ref_id is nullable). An offer can exist without a registration.
-- DERIVE, no campus column:
--   placement_drive_attendance — registration_id
--   placement_eligibility_snapshots — registration on (drive_id, student_id)
--     when one exists. No registration means no participation campus. Do not
--     read the live qualification campus.
--   placement_assessment_participants — registration on (drive_id, student_id)
--   placement_assessment_results — participant, then that registration
--   placement_selection_candidates — registration on (drive_id, student_id),
--     else the offer on (drive_id, student_id)
--   placement_selection_decisions — candidate, then the candidate rule
--   placement_interview_appointments — candidate, then the candidate rule
--   placement_final_selections — drive header, no student. No campus column.
--   placement_final_selection_results — offer via final_selection_result_id,
--     else registration on (drive_id, student_id)
--   placement_joinings — offer_id (always present, unique)
--
-- Existing NULL snapshots on non-ISSM tenants stay null. ISSM legacy rows
-- are ALU because there were no Malaysian-campus live students before rollout.

-- ---------------------------------------------------------------------------
-- Snapshot columns, then the ISSM ALU stamp, then the immutability trigger.
-- ---------------------------------------------------------------------------
alter table public.placement_registrations
  add column campus_id uuid references public.campuses (id) on delete restrict,
  add column campus_code text;

alter table public.placement_registrations
  add constraint placement_registrations_campus_code_check
  check (campus_code is null or campus_code in ('ALU', 'MUST'));

comment on column public.placement_registrations.campus_id is
  'Campus frozen at insert from the student current campus. Immutable after insert.';
comment on column public.placement_registrations.campus_code is
  'ALU/MUST copy of campuses.code at insert. Placement contracts use this text.';

create index placement_registrations_institution_campus_idx
  on public.placement_registrations (institution_id, campus_id);

alter table public.placement_offers
  add column campus_id uuid references public.campuses (id) on delete restrict,
  add column campus_code text;

alter table public.placement_offers
  add constraint placement_offers_campus_code_check
  check (campus_code is null or campus_code in ('ALU', 'MUST'));

comment on column public.placement_offers.campus_id is
  'Campus at insert. Immutable. An offer does not require a registration.';
comment on column public.placement_offers.campus_code is
  'ALU/MUST copy of campuses.code at insert. Placement contracts use this text.';

create index placement_offers_institution_campus_idx
  on public.placement_offers (institution_id, campus_id);

-- One ACTIVE ISSM institution and one ACTIVE ALU campus. Ambiguous rows are skipped.
-- Runs before the immutability trigger so null legacy rows can be stamped.
update public.placement_registrations registration
set campus_id = alu.id,
    campus_code = 'ALU'
from public.institutions institution
join public.campuses alu
  on alu.institution_id = institution.id
 and alu.code = 'ALU'
 and alu.status = 'ACTIVE'
where registration.institution_id = institution.id
  and registration.campus_id is null
  and registration.campus_code is null
  and institution.status = 'ACTIVE'
  and institution.short_name = 'ISSM'
  and (
    select count(*)
    from public.institutions candidate
    where candidate.status = 'ACTIVE'
      and candidate.short_name = 'ISSM'
  ) = 1
  and (
    select count(*)
    from public.campuses campus
    where campus.institution_id = institution.id
      and campus.status = 'ACTIVE'
      and campus.code = 'ALU'
  ) = 1;

update public.placement_offers offer
set campus_id = alu.id,
    campus_code = 'ALU'
from public.institutions institution
join public.campuses alu
  on alu.institution_id = institution.id
 and alu.code = 'ALU'
 and alu.status = 'ACTIVE'
where offer.institution_id = institution.id
  and offer.campus_id is null
  and offer.campus_code is null
  and institution.status = 'ACTIVE'
  and institution.short_name = 'ISSM'
  and (
    select count(*)
    from public.institutions candidate
    where candidate.status = 'ACTIVE'
      and candidate.short_name = 'ISSM'
  ) = 1
  and (
    select count(*)
    from public.campuses campus
    where campus.institution_id = institution.id
      and campus.status = 'ACTIVE'
      and campus.code = 'ALU'
  ) = 1;

create or replace function public.placement_snapshot_campus_from_student()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_campus uuid;
  v_code text;
begin
  if tg_op = 'UPDATE' then
    if new.campus_id is distinct from old.campus_id
       or new.campus_code is distinct from old.campus_code then
      raise exception 'PLACEMENT_CAMPUS_SNAPSHOT_IMMUTABLE';
    end if;
    return new;
  end if;

  -- INSERT always copies the student's current campus. A supplied value is
  -- accepted only when it is that same campus.
  select profile.current_campus_id, campus.code
    into v_campus, v_code
  from public.student_profiles profile
  left join public.campuses campus
    on campus.id = profile.current_campus_id
   and campus.institution_id = profile.institution_id
  where profile.id = new.student_id
    and profile.institution_id = new.institution_id;

  if v_code is not null and v_code not in ('ALU', 'MUST') then
    v_code := null;
  end if;

  if new.campus_id is not null and new.campus_id is distinct from v_campus then
    raise exception 'PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH';
  end if;
  if new.campus_code is not null and new.campus_code is distinct from v_code then
    raise exception 'PLACEMENT_CAMPUS_SNAPSHOT_MISMATCH';
  end if;

  new.campus_id := v_campus;
  new.campus_code := v_code;
  return new;
end;
$$;

revoke all on function public.placement_snapshot_campus_from_student()
  from public, anon, authenticated;

drop trigger if exists placement_registrations_snapshot_campus
  on public.placement_registrations;
create trigger placement_registrations_snapshot_campus
before insert or update of campus_id, campus_code
on public.placement_registrations
for each row execute function public.placement_snapshot_campus_from_student();

drop trigger if exists placement_offers_snapshot_campus
  on public.placement_offers;
create trigger placement_offers_snapshot_campus
before insert or update of campus_id, campus_code
on public.placement_offers
for each row execute function public.placement_snapshot_campus_from_student();

comment on column public.placement_drive_attendance.registration_id is
  'Historical campus is placement_registrations.campus_code via registration_id.';

-- Registration first. Offer only when this drive participation has no registration.
create or replace function public.placement_participation_campus_code(
  p_institution_id uuid,
  p_drive_id uuid,
  p_student_id uuid
)
returns text
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(
    (
      select registration.campus_code
      from public.placement_registrations registration
      where registration.institution_id = p_institution_id
        and registration.drive_id = p_drive_id
        and registration.student_id = p_student_id
      limit 1
    ),
    (
      select offer.campus_code
      from public.placement_offers offer
      where offer.institution_id = p_institution_id
        and offer.drive_id = p_drive_id
        and offer.student_id = p_student_id
      order by offer.created_at
      limit 1
    )
  )
  where p_institution_id is not distinct from public.current_app_user_institution_id();
$$;

revoke all on function public.placement_participation_campus_code(uuid, uuid, uuid)
  from public, anon;
grant execute on function public.placement_participation_campus_code(uuid, uuid, uuid)
  to authenticated;

comment on function public.placement_participation_campus_code(uuid, uuid, uuid) is
  'Historical ALU/MUST for one drive participation in the caller institution. A different institution returns null. Never reads placement_student_qualifications.campus.';

create or replace function public.placement_offer_historical_campus_code(p_offer_id uuid)
returns text
language sql
stable
security invoker
set search_path = public
as $$
  select offer.campus_code
  from public.placement_offers offer
  where offer.id = p_offer_id
    and offer.institution_id = public.current_app_user_institution_id();
$$;

revoke all on function public.placement_offer_historical_campus_code(uuid)
  from public, anon;
grant execute on function public.placement_offer_historical_campus_code(uuid)
  to authenticated;

create or replace function public.placement_joining_historical_campus_code(p_joining_id uuid)
returns text
language sql
stable
security invoker
set search_path = public
as $$
  select offer.campus_code
  from public.placement_joinings joining
  join public.placement_offers offer
    on offer.id = joining.offer_id
   and offer.institution_id = joining.institution_id
  where joining.id = p_joining_id
    and joining.institution_id = public.current_app_user_institution_id();
$$;

revoke all on function public.placement_joining_historical_campus_code(uuid)
  from public, anon;
grant execute on function public.placement_joining_historical_campus_code(uuid)
  to authenticated;

-- SELECT only. GSA only. Does not UPDATE snapshot rows.
create or replace function public.reconcile_placement_campus_snapshots()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid := public.current_app_user_institution_id();
begin
  if auth.uid() is null
     or v_inst is null
     or not public.current_app_user_is_active()
     or not public.is_global_super_admin() then
    raise exception 'FORBIDDEN';
  end if;
  return jsonb_build_object(
    'registrations_missing_snapshot', (
      select count(*)
      from public.placement_registrations registration
      where registration.institution_id = v_inst
        and registration.campus_id is null
    ),
    'offers_missing_snapshot', (
      select count(*)
      from public.placement_offers offer
      where offer.institution_id = v_inst
        and offer.campus_id is null
    )
  );
end;
$$;

revoke all on function public.reconcile_placement_campus_snapshots()
  from public, anon;
grant execute on function public.reconcile_placement_campus_snapshots()
  to authenticated;

comment on function public.reconcile_placement_campus_snapshots() is
  'GSA read-only counts of null snapshots in the caller institution only. Does not update rows.';

-- ---------------------------------------------------------------------------
-- New qualification rows take the student current campus, not institution
-- short_name. 20261003120000 is applied and is not edited.
-- ---------------------------------------------------------------------------
create or replace function public.fetch_placement_students_from_academics()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_inserted integer := 0;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    raise exception 'PLACEMENT_STUDENT_DATA_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_STUDENT_DATA_FORBIDDEN';
  end if;

  insert into public.placement_student_qualifications (
    institution_id, student_id, campus, provenance, created_by, updated_by
  )
  select
    v_inst,
    profile.id,
    case
      when campus.code in ('ALU', 'MUST') then campus.code
      else null
    end,
    'ACADEMICS_FETCH',
    auth.uid(),
    auth.uid()
  from public.student_profiles profile
  left join public.campuses campus
    on campus.id = profile.current_campus_id
   and campus.institution_id = profile.institution_id
  where profile.institution_id = v_inst
    and profile.status = 'ACTIVE'
  on conflict (institution_id, student_id) do nothing;

  get diagnostics v_inserted = row_count;
  return jsonb_build_object(
    'linked', v_inserted,
    'campus', null,
    'campus_source', 'student_current_campus'
  );
end;
$$;

comment on function public.fetch_placement_students_from_academics() is
  'Links active academic students. Campus on a new qualification row is student_profiles.current_campus_id via campuses.code, not institutions.short_name.';

-- ---------------------------------------------------------------------------
-- Target allocation. Caller supplies the open transfer and the target
-- batch, semester, section, and house. Student, campus, mentor, and class
-- teacher are not arguments.
-- ---------------------------------------------------------------------------
create or replace function public.complete_student_campus_transfer(
  p_transfer_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid,
  p_house_id uuid
)
returns public.student_campus_transfers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_transfer public.student_campus_transfers%rowtype;
  v_existing public.student_campus_transfers%rowtype;
  v_student public.student_profiles%rowtype;
  v_batch public.batches%rowtype;
  v_semester public.semesters%rowtype;
  v_section public.sections%rowtype;
  v_house public.academic_houses%rowtype;
  v_prior_programme uuid;
  v_specialization uuid;
  v_awarding uuid;
  v_programme uuid;
  v_role text;
  v_enrolment_id uuid;
  v_house_assignment_id uuid;
begin
  if v_actor is null
     or v_inst is null
     or not public.current_app_user_is_active() then
    raise exception 'FORBIDDEN';
  end if;
  -- Admissions-only, faculty, students, and placement coordinators are not
  -- completers. is_academic_admin() is true for GSA and Academics Admin.
  if not public.is_academic_admin() then
    raise exception 'FORBIDDEN';
  end if;
  if p_transfer_id is null then
    raise exception 'TRANSFER_NOT_FOUND';
  end if;

  select *
    into v_transfer
  from public.student_campus_transfers transfer
  where transfer.id = p_transfer_id
  for update;
  if not found or v_transfer.institution_id is distinct from v_inst then
    raise exception 'TRANSFER_NOT_FOUND';
  end if;

  -- GSA passes for any ACTIVE campus in the institution. Campus staff must
  -- hold that campus. Source-only access fails here.
  perform public.assert_current_app_user_campus_access(v_transfer.to_campus_id);

  if v_transfer.status = 'COMPLETED' then
    return v_transfer;
  end if;
  if v_transfer.status <> 'READY_FOR_ALLOCATION' then
    raise exception 'TRANSFER_NOT_READY';
  end if;

  select *
    into v_student
  from public.student_profiles profile
  where profile.id = v_transfer.student_profile_id
    and profile.institution_id = v_inst
  for update;
  if not found then
    raise exception 'STUDENT_NOT_FOUND';
  end if;
  -- Start already moved current campus. Completion must not move it again.
  if v_student.current_campus_id is distinct from v_transfer.to_campus_id then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  if p_batch_id is null or p_semester_id is null or p_section_id is null or p_house_id is null then
    raise exception 'HIERARCHY_INVALID';
  end if;

  select * into v_batch from public.batches where id = p_batch_id;
  select * into v_semester from public.semesters where id = p_semester_id;
  select * into v_section from public.sections where id = p_section_id;
  select * into v_house from public.academic_houses where id = p_house_id;

  if v_batch.id is null
     or v_semester.id is null
     or v_section.id is null
     or v_house.id is null then
    raise exception 'HIERARCHY_INVALID';
  end if;
  if v_batch.institution_id is distinct from v_inst
     or v_semester.institution_id is distinct from v_inst
     or v_section.institution_id is distinct from v_inst
     or v_house.institution_id is distinct from v_inst then
    raise exception 'HIERARCHY_INVALID';
  end if;
  if v_batch.status <> 'ACTIVE'
     or v_semester.status <> 'ACTIVE'
     or v_section.status <> 'ACTIVE'
     or v_house.status <> 'ACTIVE' then
    raise exception 'HIERARCHY_INVALID';
  end if;
  if v_batch.campus_id is distinct from v_transfer.to_campus_id then
    raise exception 'BATCH_CAMPUS_MISMATCH';
  end if;
  if v_section.campus_id is distinct from v_transfer.to_campus_id
     or v_section.campus_id is distinct from v_batch.campus_id then
    raise exception 'SECTION_CAMPUS_MISMATCH';
  end if;
  if v_house.campus_id is distinct from v_transfer.to_campus_id then
    raise exception 'HOUSE_CAMPUS_MISMATCH';
  end if;
  if v_section.batch_id is distinct from v_batch.id
     or v_section.semester_id is distinct from v_semester.id
     or v_semester.programme_id is distinct from v_batch.programme_id then
    raise exception 'HIERARCHY_INVALID';
  end if;

  -- batch.programme_id is what the enrolment hierarchy accepts. The programme
  -- closed by this transfer must be that same programme.
  select enrolment.programme_id, enrolment.specialization_id, enrolment.awarding_university_id
    into v_prior_programme, v_specialization, v_awarding
  from public.student_academic_enrolments enrolment
  where enrolment.student_profile_id = v_student.id
    and enrolment.institution_id = v_inst
    and enrolment.status = 'CLOSED'
    and enrolment.change_reason = 'CAMPUS_TRANSFER'
  order by enrolment.updated_at desc
  limit 1;

  v_programme := v_batch.programme_id;
  if v_prior_programme is not null and v_prior_programme is distinct from v_programme then
    raise exception 'PROGRAMME_INCOMPATIBLE';
  end if;
  if v_prior_programme is null then
    v_specialization := null;
    v_awarding := null;
  end if;

  if exists (
    select 1
    from public.student_academic_enrolments enrolment
    where enrolment.student_profile_id = v_student.id
      and enrolment.status = 'ACTIVE'
  ) then
    raise exception 'ENROLMENT_ALREADY_ACTIVE';
  end if;
  if exists (
    select 1
    from public.student_house_assignments assignment
    where assignment.student_profile_id = v_student.id
      and assignment.status = 'ACTIVE'
  ) then
    raise exception 'HOUSE_ALREADY_ACTIVE';
  end if;

  insert into public.student_academic_enrolments (
    institution_id,
    student_profile_id,
    programme_id,
    batch_id,
    semester_id,
    section_id,
    specialization_id,
    awarding_university_id,
    status,
    effective_from,
    effective_to,
    change_reason,
    created_by
  ) values (
    v_inst,
    v_student.id,
    v_programme,
    v_batch.id,
    v_semester.id,
    v_section.id,
    v_specialization,
    v_awarding,
    'ACTIVE',
    v_transfer.effective_on,
    null,
    null,
    v_actor
  )
  returning id into v_enrolment_id;

  insert into public.student_house_assignments (
    institution_id,
    student_profile_id,
    house_id,
    effective_from,
    effective_to,
    status,
    assigned_by
  ) values (
    v_inst,
    v_student.id,
    v_house.id,
    v_transfer.effective_on::timestamptz,
    null,
    'ACTIVE',
    v_actor
  )
  returning id into v_house_assignment_id;

  update public.student_campus_transfers
  set status = 'COMPLETED',
      completed_at = now()
  where id = v_transfer.id
    and status = 'READY_FOR_ALLOCATION'
  returning * into v_transfer;
  if not found then
    raise exception 'TRANSFER_NOT_READY';
  end if;

  v_role := case
    when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN'
    else 'ACADEMIC_ADMIN'
  end;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  ) values (
    v_inst,
    v_actor,
    v_role,
    'STUDENT_CAMPUS_TRANSFER_COMPLETED',
    'student_campus_transfers',
    v_transfer.id,
    jsonb_build_object(
      'student_profile_id', v_student.id,
      'status', 'READY_FOR_ALLOCATION',
      'current_campus_id', v_student.current_campus_id
    ),
    jsonb_build_object(
      'student_profile_id', v_student.id,
      'status', 'COMPLETED',
      'enrolment_id', v_enrolment_id,
      'house_assignment_id', v_house_assignment_id,
      'batch_id', v_batch.id,
      'semester_id', v_semester.id,
      'section_id', v_section.id,
      'house_id', v_house.id,
      'current_campus_id', v_student.current_campus_id
    ),
    'CAMPUS_TRANSFER_COMPLETED'
  );

  return v_transfer;
exception
  when unique_violation then
    select *
      into v_existing
    from public.student_campus_transfers transfer
    where transfer.id = p_transfer_id;
    if v_existing.status = 'COMPLETED' then
      return v_existing;
    end if;
    raise exception 'ENROLMENT_ALREADY_ACTIVE';
end;
$$;

comment on function public.complete_student_campus_transfer(uuid, uuid, uuid, uuid, uuid) is
  'Allocate the target batch, section, and house for one READY_FOR_ALLOCATION transfer. Does not change current_campus_id, mentor, or class teacher. A second call on a COMPLETED transfer returns that row. Errors: FORBIDDEN, CAMPUS_FORBIDDEN, TRANSFER_NOT_FOUND, TRANSFER_NOT_READY, STUDENT_NOT_FOUND, CAMPUS_MISMATCH, HIERARCHY_INVALID, BATCH_CAMPUS_MISMATCH, SECTION_CAMPUS_MISMATCH, HOUSE_CAMPUS_MISMATCH, PROGRAMME_INCOMPATIBLE, ENROLMENT_ALREADY_ACTIVE, HOUSE_ALREADY_ACTIVE.';

revoke all on function public.complete_student_campus_transfer(uuid, uuid, uuid, uuid, uuid)
  from public, anon;
grant execute on function public.complete_student_campus_transfer(uuid, uuid, uuid, uuid, uuid)
  to authenticated;

-- Target academics can read a completed transfer into their campus.
-- NULL campus visibility is unchanged. Source history policy is unchanged.
create policy student_campus_transfers_select_target_completed
on public.student_campus_transfers
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and status = 'COMPLETED'
  and public.operational_row_campus_visible(to_campus_id)
);

create or replace function public.list_student_campus_transfer_history(
  p_student_profile_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  if auth.uid() is null
     or not public.current_app_user_is_active()
     or p_student_profile_id is null then
    return '[]'::jsonb;
  end if;
  if not (
    public.is_global_super_admin()
    or public.is_academic_admin()
    or public.is_admissions_module_admin()
  ) then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or not exists (
    select 1
    from public.student_profiles profile
    where profile.id = p_student_profile_id
      and profile.institution_id = v_inst
  ) then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', transfer.id,
      'student_profile_id', transfer.student_profile_id,
      'from_campus_id', transfer.from_campus_id,
      'from_campus_code', from_campus.code,
      'from_campus_name', from_campus.name,
      'to_campus_id', transfer.to_campus_id,
      'to_campus_code', to_campus.code,
      'to_campus_name', to_campus.name,
      'effective_on', transfer.effective_on,
      'reason', transfer.reason,
      'note', transfer.note,
      'status', transfer.status,
      'initiated_by', transfer.initiated_by,
      'initiated_by_name', actor.full_name,
      'completed_at', transfer.completed_at,
      'created_at', transfer.created_at
    ) order by transfer.created_at desc)
    from public.student_campus_transfers transfer
    join public.campuses from_campus on from_campus.id = transfer.from_campus_id
    join public.campuses to_campus on to_campus.id = transfer.to_campus_id
    join public.users actor on actor.id = transfer.initiated_by
    where transfer.student_profile_id = p_student_profile_id
      and transfer.institution_id = v_inst
      and (
        public.is_global_super_admin()
        or public.operational_row_campus_visible(transfer.from_campus_id)
        or (
          public.is_academic_admin()
          and public.operational_row_campus_visible(transfer.to_campus_id)
        )
      )
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_student_campus_transfer_history(uuid)
  from public, anon;
grant execute on function public.list_student_campus_transfer_history(uuid)
  to authenticated;

comment on function public.list_student_campus_transfer_history(uuid) is
  'Read-only transfer history for one student. Faculty, students, and placement staff receive an empty list.';

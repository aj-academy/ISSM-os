-- Phase 3A: canonical student campus transfer.
-- One auth user, one public.users row, one student_profile.
-- Historical enrolment, house, attendance, marks, and admission snapshots stay.
-- The start RPC also syncs placement_student_qualifications.campus_id in the
-- same transaction. The legacy campus text label is not the campus boundary.
-- Historical placement snapshots are not rewritten here.
-- Does not edit applied migrations. Does not backfill. Does not infer campus
-- from awarding university.

-- ---------------------------------------------------------------------------
-- Transfer ledger. One unresolved READY_FOR_ALLOCATION row per student.
-- A later completed transfer can be followed by another open transfer.
-- ---------------------------------------------------------------------------
create table public.student_campus_transfers (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  student_profile_id uuid not null references public.student_profiles (id) on delete restrict,
  from_campus_id uuid not null references public.campuses (id) on delete restrict,
  to_campus_id uuid not null references public.campuses (id) on delete restrict,
  effective_on date not null,
  reason text not null,
  note text,
  initiated_by uuid not null references public.users (id) on delete restrict,
  status text not null default 'READY_FOR_ALLOCATION',
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint student_campus_transfers_status_check check (
    status in ('READY_FOR_ALLOCATION', 'COMPLETED', 'CANCELLED')
  ),
  constraint student_campus_transfers_campus_diff_check check (
    from_campus_id <> to_campus_id
  ),
  constraint student_campus_transfers_reason_check check (
    length(btrim(reason)) > 0
  ),
  constraint student_campus_transfers_completed_at_check check (
    (status = 'COMPLETED' and completed_at is not null)
    or (status <> 'COMPLETED' and completed_at is null)
  )
);

comment on table public.student_campus_transfers is
  'Campus move for one student_profile. Source and target are derived by transfer_student_campus. Original admission campus is not this table.';

create unique index student_campus_transfers_one_open_uidx
  on public.student_campus_transfers (student_profile_id)
  where status = 'READY_FOR_ALLOCATION';

create index student_campus_transfers_from_campus_idx
  on public.student_campus_transfers (institution_id, from_campus_id, status, created_at desc);

create index student_campus_transfers_to_campus_idx
  on public.student_campus_transfers (institution_id, to_campus_id, status, created_at desc);

create index student_campus_transfers_student_idx
  on public.student_campus_transfers (student_profile_id, created_at desc);

-- A non-null current campus may change only inside transfer_student_campus.
-- First assignment from NULL stays available to admissions handover.
create or replace function public.enforce_student_current_campus_transfer_only()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and old.current_campus_id is not null
     and new.current_campus_id is distinct from old.current_campus_id
     and current_setting('issm.campus_transfer', true) is distinct from '1' then
    raise exception 'CAMPUS_TRANSFER_REQUIRED';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_student_current_campus_transfer_only()
  from public, anon, authenticated;

-- Current placement campus follows the student. The legacy campus text check
-- is unchanged and is not the operational campus.
alter table public.placement_student_qualifications
  add column campus_id uuid references public.campuses (id) on delete restrict;

comment on column public.placement_student_qualifications.campus_id is
  'Current placement campus copy of student_profiles.current_campus_id. The campus text column is a legacy label.';

create index placement_student_qualifications_institution_campus_idx
  on public.placement_student_qualifications (institution_id, campus_id);

drop trigger if exists student_profiles_current_campus_transfer_only
  on public.student_profiles;
create trigger student_profiles_current_campus_transfer_only
before update of current_campus_id on public.student_profiles
for each row execute function public.enforce_student_current_campus_transfer_only();

-- ---------------------------------------------------------------------------
-- Canonical transfer. Caller cannot supply source campus, institution,
-- section, or house. Those are read from the locked student row.
-- Allowed: Global Super Admin, source-campus Academics Admin, source-campus
-- Admissions Admin. Faculty, students, and Placement Coordinators are denied.
-- A target-campus admin without source access is denied.
-- ---------------------------------------------------------------------------
create or replace function public.transfer_student_campus(
  p_student_profile_id uuid,
  p_to_campus_id uuid,
  p_effective_on date,
  p_reason text,
  p_note text
)
returns public.student_campus_transfers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_inst uuid := public.current_app_user_institution_id();
  v_student public.student_profiles%rowtype;
  v_from uuid;
  v_to_status text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_role text;
  v_transfer public.student_campus_transfers%rowtype;
  v_closed_enrolment uuid;
  v_closed_house uuid;
  v_target_code text;
  v_qual_synced boolean := false;
begin
  if p_effective_on is null then
    raise exception 'EFFECTIVE_DATE_REQUIRED';
  end if;
  if p_effective_on < date '2000-01-01' or p_effective_on > (current_date + 366) then
    raise exception 'EFFECTIVE_DATE_INVALID';
  end if;
  if v_reason = '' then
    raise exception 'TRANSFER_REASON_REQUIRED';
  end if;
  if v_actor is null
     or v_inst is null
     or not public.current_app_user_is_active() then
    raise exception 'FORBIDDEN';
  end if;
  -- is_academic_admin() and is_admissions_module_admin() are true for GSA.
  -- They are false for Faculty, Student, and Placement Coordinator.
  if not (public.is_academic_admin() or public.is_admissions_module_admin()) then
    raise exception 'FORBIDDEN';
  end if;
  if p_student_profile_id is null or p_to_campus_id is null then
    raise exception 'STUDENT_NOT_FOUND';
  end if;

  select *
    into v_student
  from public.student_profiles profile
  where profile.id = p_student_profile_id
  for update;
  if not found or v_student.institution_id is distinct from v_inst then
    raise exception 'STUDENT_NOT_FOUND';
  end if;

  v_from := v_student.current_campus_id;
  if v_from is null then
    raise exception 'CAMPUS_REQUIRED';
  end if;

  -- Source campus only. Target-campus access is not sufficient.
  perform public.assert_current_app_user_campus_access(v_from);

  select campus.status
    into v_to_status
  from public.campuses campus
  where campus.id = p_to_campus_id
    and campus.institution_id = v_inst;
  if v_to_status is null then
    raise exception 'CAMPUS_NOT_FOUND';
  end if;
  if v_to_status <> 'ACTIVE' then
    raise exception 'CAMPUS_INACTIVE';
  end if;
  if p_to_campus_id = v_from then
    raise exception 'SAME_CAMPUS';
  end if;

  if exists (
    select 1
    from public.student_campus_transfers open_transfer
    where open_transfer.student_profile_id = v_student.id
      and open_transfer.status = 'READY_FOR_ALLOCATION'
  ) then
    raise exception 'TRANSFER_ALREADY_OPEN';
  end if;

  select enrolment.id
    into v_closed_enrolment
  from public.student_academic_enrolments enrolment
  where enrolment.student_profile_id = v_student.id
    and enrolment.institution_id = v_inst
    and enrolment.status = 'ACTIVE'
  for update;

  if v_closed_enrolment is not null then
    update public.student_academic_enrolments
    set status = 'CLOSED',
        effective_to = greatest(p_effective_on, effective_from),
        change_reason = 'CAMPUS_TRANSFER',
        closed_by = v_actor,
        updated_at = now()
    where id = v_closed_enrolment
      and status = 'ACTIVE';
  end if;

  select assignment.id
    into v_closed_house
  from public.student_house_assignments assignment
  where assignment.student_profile_id = v_student.id
    and assignment.institution_id = v_inst
    and assignment.status = 'ACTIVE'
  for update;

  if v_closed_house is not null then
    update public.student_house_assignments
    set status = 'CLOSED',
        effective_to = greatest(p_effective_on::timestamptz, effective_from),
        updated_at = now()
    where id = v_closed_house
      and status = 'ACTIVE';
  end if;

  v_role := case
    when public.is_global_super_admin() then 'GLOBAL_SUPER_ADMIN'
    when public.is_academic_admin() then 'ACADEMIC_ADMIN'
    else 'ADMISSIONS_ADMIN'
  end;

  insert into public.student_campus_transfers (
    institution_id,
    student_profile_id,
    from_campus_id,
    to_campus_id,
    effective_on,
    reason,
    note,
    initiated_by,
    status,
    completed_at
  ) values (
    v_inst,
    v_student.id,
    v_from,
    p_to_campus_id,
    p_effective_on,
    v_reason,
    v_note,
    v_actor,
    'READY_FOR_ALLOCATION',
    null
  )
  returning * into v_transfer;

  perform set_config('issm.campus_transfer', '1', true);

  update public.student_profiles
  set current_campus_id = p_to_campus_id,
      updated_by = v_actor,
      updated_at = now()
  where id = v_student.id
    and institution_id = v_inst
    and current_campus_id = v_from;
  if not found then
    raise exception 'CAMPUS_MISMATCH';
  end if;

  -- Current placement campus follows the student for any active campus code.
  -- Marks and the placement identity stay. Section, house, and mentor on the
  -- qualification row are current copies and are cleared. The legacy campus
  -- text label is left unchanged. Historical drive snapshots are untouched.
  select campus.code
    into v_target_code
  from public.campuses campus
  where campus.id = p_to_campus_id
    and campus.institution_id = v_inst;
  update public.placement_student_qualifications
  set campus_id = p_to_campus_id,
      section_name = null,
      house = null,
      mentor_id = null,
      updated_by = v_actor,
      updated_at = now()
  where student_id = v_student.id
    and institution_id = v_inst;
  v_qual_synced := found;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason
  ) values (
    v_inst,
    v_actor,
    v_role,
    'STUDENT_CAMPUS_TRANSFER_STARTED',
    'student_campus_transfers',
    v_transfer.id,
    jsonb_build_object(
      'student_profile_id', v_student.id,
      'user_id', v_student.user_id,
      'current_campus_id', v_from,
      'enrolment_id', v_closed_enrolment,
      'house_assignment_id', v_closed_house
    ),
    jsonb_build_object(
      'student_profile_id', v_student.id,
      'user_id', v_student.user_id,
      'current_campus_id', p_to_campus_id,
      'transfer_id', v_transfer.id,
      'status', 'READY_FOR_ALLOCATION',
      'placement_qualification_synced', v_qual_synced,
      'placement_campus_id', p_to_campus_id,
      'placement_campus_code', v_target_code
    ),
    'CAMPUS_TRANSFER'
  );

  return v_transfer;
exception
  when unique_violation then
    raise exception 'TRANSFER_ALREADY_OPEN';
end;
$$;

comment on function public.transfer_student_campus(uuid, uuid, date, text, text) is
  'Move one student_profile from the locked current campus to p_to_campus_id. Closes the ACTIVE enrolment and ACTIVE house assignment. Syncs placement_student_qualifications.campus_id to the target campus and clears current section, house, and mentor copies. Does not insert a user, student_profile, or placement identity, and does not rewrite admission, attendance, marks, timetable, historical placement snapshots, or the legacy campus text label. Errors: FORBIDDEN, STUDENT_NOT_FOUND, CAMPUS_REQUIRED, CAMPUS_NOT_FOUND, CAMPUS_INACTIVE, CAMPUS_FORBIDDEN, SAME_CAMPUS, TRANSFER_ALREADY_OPEN, EFFECTIVE_DATE_REQUIRED, EFFECTIVE_DATE_INVALID, TRANSFER_REASON_REQUIRED, CAMPUS_MISMATCH.';

revoke all on function public.transfer_student_campus(uuid, uuid, date, text, text)
  from public, anon;
grant execute on function public.transfer_student_campus(uuid, uuid, date, text, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Read policies. No client insert or update. Mutations stay on the RPC.
-- Source admins see history for their campus. Target Academics see an open
-- transfer into their campus. GSA is institution-wide.
-- ---------------------------------------------------------------------------
revoke all on table public.student_campus_transfers from public, anon, authenticated;
grant select on table public.student_campus_transfers to authenticated;

alter table public.student_campus_transfers enable row level security;
alter table public.student_campus_transfers force row level security;

create policy student_campus_transfers_select_gsa
on public.student_campus_transfers
for select
to authenticated
using (
  public.is_global_super_admin()
  and public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
);

create policy student_campus_transfers_select_source_admin
on public.student_campus_transfers
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and (public.is_academic_admin() or public.is_admissions_module_admin())
  and public.operational_row_campus_visible(from_campus_id)
);

create policy student_campus_transfers_select_target_academics
on public.student_campus_transfers
for select
to authenticated
using (
  public.current_app_user_is_active()
  and institution_id = public.current_app_user_institution_id()
  and public.is_academic_admin()
  and status = 'READY_FOR_ALLOCATION'
  and public.operational_row_campus_visible(to_campus_id)
);

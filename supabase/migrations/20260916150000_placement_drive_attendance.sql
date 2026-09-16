-- ISSM College OS
-- Placement Phase 5: Placement Drive Attendance
-- Additive only. Completely separate from Academic module attendance tables.
-- Does not create Placement staff roles, notifications, assessment, or Student self check-in.
-- Lifecycle decision: mark and correct only while Drive status = IN_PROGRESS.
-- COMPLETED / REGISTRATION_CLOSED / OPEN / DRAFT / CANCELLED mutations are denied.

-- Supports composite FK so attendance cannot bind mismatched registration/drive/student/institution.
create unique index if not exists placement_registrations_id_drive_student_institution_uidx
  on public.placement_registrations (id, drive_id, student_id, institution_id);

create table public.placement_drive_attendance (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  registration_id uuid not null references public.placement_registrations (id) on delete restrict,
  status text not null,
  marked_at timestamptz not null,
  marked_by_user_id uuid not null references public.users (id) on delete restrict,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint placement_drive_attendance_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_drive_attendance_student_institution_fkey
    foreign key (student_id, institution_id)
    references public.student_profiles (id, institution_id)
    on delete restrict,
  constraint placement_drive_attendance_registration_consistency_fkey
    foreign key (registration_id, drive_id, student_id, institution_id)
    references public.placement_registrations (id, drive_id, student_id, institution_id)
    on delete restrict,
  constraint placement_drive_attendance_status_check check (
    status in ('PRESENT', 'ABSENT')
  ),
  constraint placement_drive_attendance_remarks_len_check check (
    remarks is null or char_length(remarks) <= 2000
  )
);

create unique index placement_drive_attendance_drive_student_uidx
  on public.placement_drive_attendance (drive_id, student_id);
create index placement_drive_attendance_institution_drive_idx
  on public.placement_drive_attendance (institution_id, drive_id, marked_at desc);
create index placement_drive_attendance_institution_student_idx
  on public.placement_drive_attendance (institution_id, student_id, marked_at desc);
create index placement_drive_attendance_registration_idx
  on public.placement_drive_attendance (registration_id);
create index placement_drive_attendance_marked_by_idx
  on public.placement_drive_attendance (marked_by_user_id);

comment on table public.placement_drive_attendance is
  'One current Placement Drive attendance row per Student per Drive. Separate from Academic module attendance tables. Mutations use mark_placement_drive_attendance only.';
comment on column public.placement_drive_attendance.student_id is
  'Canonical public.student_profiles.id. Not a Placement-owned student master.';
comment on column public.placement_drive_attendance.registration_id is
  'Must reference the REGISTERED placement_registrations row for the same drive + student + institution.';
comment on column public.placement_drive_attendance.status is
  'Phase 5 statuses only: PRESENT or ABSENT.';
comment on column public.placement_drive_attendance.marked_by_user_id is
  'Derived from auth.uid() inside the RPC. Never accepted from the browser.';

create trigger placement_drive_attendance_set_updated_at
before update on public.placement_drive_attendance
for each row execute function public.set_updated_at();

revoke all on table public.placement_drive_attendance from public, anon, authenticated;
grant select on table public.placement_drive_attendance to authenticated;

alter table public.placement_drive_attendance enable row level security;
alter table public.placement_drive_attendance force row level security;

create policy placement_drive_attendance_select_super_admin
on public.placement_drive_attendance
for select
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_drive_attendance_select_own_student
on public.placement_drive_attendance
for select
to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and student_id in (
    select sp.id
    from public.student_profiles sp
    where sp.user_id = auth.uid()
      and sp.institution_id = public.current_app_user_institution_id()
  )
);

create or replace function public.placement_attendance_write_required_audit(
  p_action text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_reason text default null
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
    'PLACEMENT_DRIVE_ATTENDANCE',
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.placement_attendance_write_required_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

comment on function public.placement_attendance_write_required_audit(text, uuid, jsonb, jsonb, text) is
  'SECURITY DEFINER. Internal Placement attendance audit insert. Failure rolls back the caller transaction. EXECUTE revoked from authenticated.';

create or replace function public.mark_placement_drive_attendance(
  p_drive_id uuid,
  p_student_id uuid,
  p_status text,
  p_reason text default null,
  p_remarks text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_drive public.placement_drives%rowtype;
  v_student public.student_profiles%rowtype;
  v_registration public.placement_registrations%rowtype;
  v_existing public.placement_drive_attendance%rowtype;
  v_row public.placement_drive_attendance%rowtype;
  v_now timestamptz;
  v_remarks text;
  v_reason text;
  v_before jsonb;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_ATTENDANCE_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_ATTENDANCE_INACTIVE';
  end if;
  if not public.is_super_admin() then
    raise exception 'PLACEMENT_ATTENDANCE_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_ATTENDANCE_INACTIVE';
  end if;
  if p_drive_id is null or p_student_id is null then
    raise exception 'PLACEMENT_ATTENDANCE_INVALID_STATUS';
  end if;
  if p_status is null or p_status not in ('PRESENT', 'ABSENT') then
    raise exception 'PLACEMENT_ATTENDANCE_INVALID_STATUS';
  end if;

  v_remarks := nullif(btrim(coalesce(p_remarks, '')), '');
  if v_remarks is not null and char_length(v_remarks) > 2000 then
    raise exception 'PLACEMENT_ATTENDANCE_INVALID_STATUS';
  end if;
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');

  select * into v_drive
  from public.placement_drives
  where id = p_drive_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'PLACEMENT_ATTENDANCE_DRIVE_NOT_FOUND';
  end if;
  if v_drive.status <> 'IN_PROGRESS' then
    raise exception 'PLACEMENT_ATTENDANCE_DRIVE_NOT_IN_PROGRESS';
  end if;

  select * into v_student
  from public.student_profiles
  where id = p_student_id
    and institution_id = v_inst;

  if not found then
    raise exception 'PLACEMENT_ATTENDANCE_STUDENT_NOT_FOUND';
  end if;

  select * into v_registration
  from public.placement_registrations
  where drive_id = v_drive.id
    and student_id = v_student.id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'PLACEMENT_ATTENDANCE_REGISTRATION_NOT_FOUND';
  end if;
  if v_registration.status <> 'REGISTERED' then
    raise exception 'PLACEMENT_ATTENDANCE_STUDENT_NOT_REGISTERED';
  end if;

  select * into v_existing
  from public.placement_drive_attendance
  where drive_id = v_drive.id
    and student_id = v_student.id
  for update;

  v_now := now();

  if found then
    if v_existing.status = p_status then
      raise exception 'PLACEMENT_ATTENDANCE_ALREADY_MARKED';
    end if;
    if v_reason is null then
      raise exception 'PLACEMENT_ATTENDANCE_CORRECTION_REASON_REQUIRED';
    end if;

    v_before := jsonb_build_object(
      'attendance_id', v_existing.id,
      'drive_id', v_existing.drive_id,
      'student_id', v_existing.student_id,
      'registration_id', v_existing.registration_id,
      'status', v_existing.status,
      'marked_at', v_existing.marked_at,
      'marked_by_user_id', v_existing.marked_by_user_id,
      'remarks', v_existing.remarks
    );

    update public.placement_drive_attendance
    set
      status = p_status,
      marked_at = v_now,
      marked_by_user_id = auth.uid(),
      remarks = v_remarks
    where id = v_existing.id
    returning * into v_row;

    perform public.placement_attendance_write_required_audit(
      'PLACEMENT_DRIVE_ATTENDANCE_CORRECTED',
      v_row.id,
      v_before,
      jsonb_build_object(
        'attendance_id', v_row.id,
        'drive_id', v_row.drive_id,
        'student_id', v_row.student_id,
        'registration_id', v_row.registration_id,
        'status', v_row.status,
        'marked_at', v_row.marked_at,
        'marked_by_user_id', v_row.marked_by_user_id,
        'remarks', v_row.remarks
      ),
      v_reason
    );

    return jsonb_build_object(
      'id', v_row.id,
      'institution_id', v_row.institution_id,
      'drive_id', v_row.drive_id,
      'student_id', v_row.student_id,
      'registration_id', v_row.registration_id,
      'status', v_row.status,
      'marked_at', v_row.marked_at,
      'marked_by_user_id', v_row.marked_by_user_id,
      'remarks', v_row.remarks,
      'created_at', v_row.created_at,
      'updated_at', v_row.updated_at,
      'corrected', true
    );
  end if;

  begin
    insert into public.placement_drive_attendance (
      institution_id,
      drive_id,
      student_id,
      registration_id,
      status,
      marked_at,
      marked_by_user_id,
      remarks
    ) values (
      v_inst,
      v_drive.id,
      v_student.id,
      v_registration.id,
      p_status,
      v_now,
      auth.uid(),
      v_remarks
    )
    returning * into v_row;
  exception
    when unique_violation then
      raise exception 'PLACEMENT_ATTENDANCE_ALREADY_MARKED';
  end;

  perform public.placement_attendance_write_required_audit(
    'PLACEMENT_DRIVE_ATTENDANCE_MARKED',
    v_row.id,
    null,
    jsonb_build_object(
      'attendance_id', v_row.id,
      'drive_id', v_row.drive_id,
      'student_id', v_row.student_id,
      'registration_id', v_row.registration_id,
      'status', v_row.status,
      'marked_at', v_row.marked_at,
      'marked_by_user_id', v_row.marked_by_user_id,
      'remarks', v_row.remarks
    ),
    null
  );

  return jsonb_build_object(
    'id', v_row.id,
    'institution_id', v_row.institution_id,
    'drive_id', v_row.drive_id,
    'student_id', v_row.student_id,
    'registration_id', v_row.registration_id,
    'status', v_row.status,
    'marked_at', v_row.marked_at,
    'marked_by_user_id', v_row.marked_by_user_id,
    'remarks', v_row.remarks,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at,
    'corrected', false
  );
end;
$$;

revoke all on function public.mark_placement_drive_attendance(uuid, uuid, text, text, text)
  from public, anon;
grant execute on function public.mark_placement_drive_attendance(uuid, uuid, text, text, text)
  to authenticated;

comment on function public.mark_placement_drive_attendance(uuid, uuid, text, text, text) is
  'SECURITY DEFINER. Active SUPER_ADMIN only. Derives actor and institution from auth.uid(). Requires REGISTERED registration and Drive IN_PROGRESS. One attendance row per student per drive. Correction requires reason. Attendance + required audit are one transaction.';

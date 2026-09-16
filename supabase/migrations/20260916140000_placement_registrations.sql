-- ISSM College OS
-- Placement Phase 4: Student Drive Registration
-- Additive only. Does not modify historical migrations.
-- Does not create a second student master, notifications, or Placement staff roles.

create unique index if not exists student_profiles_id_institution_uidx
  on public.student_profiles (id, institution_id);

create unique index if not exists placement_eligibility_generations_id_institution_uidx
  on public.placement_eligibility_generations (id, institution_id);

create or replace function public.is_student()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.users u on u.id = ur.user_id
    where ur.user_id = auth.uid()
      and ur.status = 'ACTIVE'
      and r.code = 'STUDENT'
      and u.status = 'ACTIVE'
  );
$$;

revoke all on function public.is_student() from public, anon;
grant execute on function public.is_student() to authenticated;

comment on function public.is_student() is
  'SECURITY DEFINER. True when auth.uid() is an active STUDENT application user.';

create table public.placement_registrations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  eligibility_generation_id uuid not null references public.placement_eligibility_generations (id) on delete restrict,
  status text not null,
  responded_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint placement_registrations_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_registrations_student_institution_fkey
    foreign key (student_id, institution_id)
    references public.student_profiles (id, institution_id)
    on delete restrict,
  constraint placement_registrations_generation_institution_fkey
    foreign key (eligibility_generation_id, institution_id)
    references public.placement_eligibility_generations (id, institution_id)
    on delete restrict,
  constraint placement_registrations_status_check check (
    status in ('REGISTERED', 'NOT_INTERESTED')
  )
);

create unique index placement_registrations_drive_student_uidx
  on public.placement_registrations (drive_id, student_id);
create index placement_registrations_institution_drive_idx
  on public.placement_registrations (institution_id, drive_id, responded_at desc);
create index placement_registrations_institution_student_idx
  on public.placement_registrations (institution_id, student_id, responded_at desc);
create index placement_registrations_generation_idx
  on public.placement_registrations (eligibility_generation_id);

comment on table public.placement_registrations is
  'One Student response per Drive. student_id is public.student_profiles.id. Mutations use respond_to_placement_drive only.';
comment on column public.placement_registrations.eligibility_generation_id is
  'Immutable link to the current eligibility generation that authorized this response.';
comment on column public.placement_registrations.status is
  'Phase 4 deliberate responses only: REGISTERED or NOT_INTERESTED. EXPIRED is reserved for a future scheduler phase.';

create trigger placement_registrations_set_updated_at
before update on public.placement_registrations
for each row execute function public.set_updated_at();

revoke all on table public.placement_registrations from public, anon, authenticated;
grant select on table public.placement_registrations to authenticated;

alter table public.placement_registrations enable row level security;
alter table public.placement_registrations force row level security;

create policy placement_registrations_select_super_admin
on public.placement_registrations
for select
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_registrations_select_own_student
on public.placement_registrations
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

create policy placement_eligibility_snapshots_select_own_student
on public.placement_eligibility_snapshots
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

create policy placement_drives_select_open_student
on public.placement_drives
for select
to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and status = 'OPEN'
);

create policy placement_eligibility_generations_select_open_student
on public.placement_eligibility_generations
for select
to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.placement_drives d
    where d.id = drive_id
      and d.institution_id = institution_id
      and d.status = 'OPEN'
  )
);

create or replace function public.placement_registration_write_required_audit(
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
    'STUDENT',
    p_action,
    'PLACEMENT_REGISTRATION',
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.placement_registration_write_required_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

comment on function public.placement_registration_write_required_audit(text, uuid, jsonb, jsonb, text) is
  'SECURITY DEFINER. Internal Placement registration audit insert. Failure rolls back the caller transaction. EXECUTE revoked from authenticated.';

create or replace function public.respond_to_placement_drive(
  p_drive_id uuid,
  p_response text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_student public.student_profiles%rowtype;
  v_drive public.placement_drives%rowtype;
  v_rule public.placement_eligibility_rules%rowtype;
  v_generation public.placement_eligibility_generations%rowtype;
  v_snapshot public.placement_eligibility_snapshots%rowtype;
  v_existing public.placement_registrations%rowtype;
  v_registration public.placement_registrations%rowtype;
  v_action text;
  v_now timestamptz;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_REGISTRATION_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_REGISTRATION_INACTIVE';
  end if;
  if not public.is_student() then
    raise exception 'PLACEMENT_REGISTRATION_NOT_STUDENT';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_REGISTRATION_INACTIVE';
  end if;
  if p_drive_id is null then
    raise exception 'PLACEMENT_REGISTRATION_INVALID_RESPONSE';
  end if;
  if p_response is null or p_response not in ('REGISTERED', 'NOT_INTERESTED') then
    raise exception 'PLACEMENT_REGISTRATION_INVALID_RESPONSE';
  end if;

  select * into v_student
  from public.student_profiles
  where user_id = auth.uid()
    and institution_id = v_inst;

  if not found then
    raise exception 'PLACEMENT_REGISTRATION_STUDENT_NOT_FOUND';
  end if;
  if v_student.status is distinct from 'ACTIVE' then
    raise exception 'PLACEMENT_REGISTRATION_STUDENT_NOT_FOUND';
  end if;

  select * into v_drive
  from public.placement_drives
  where id = p_drive_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'PLACEMENT_REGISTRATION_DRIVE_NOT_FOUND';
  end if;
  if v_drive.status <> 'OPEN' then
    raise exception 'PLACEMENT_REGISTRATION_DRIVE_NOT_OPEN';
  end if;

  v_now := now();
  if v_drive.registration_opens_at is null
     or v_drive.registration_deadline is null then
    raise exception 'PLACEMENT_REGISTRATION_NOT_OPEN';
  end if;
  if v_now < v_drive.registration_opens_at then
    raise exception 'PLACEMENT_REGISTRATION_NOT_OPEN';
  end if;
  if v_now > v_drive.registration_deadline then
    raise exception 'PLACEMENT_REGISTRATION_CLOSED';
  end if;

  select * into v_rule
  from public.placement_eligibility_rules
  where drive_id = v_drive.id
    and institution_id = v_inst
  order by rule_version desc
  limit 1;

  if not found then
    raise exception 'PLACEMENT_REGISTRATION_NOT_ELIGIBLE';
  end if;

  select * into v_generation
  from public.placement_eligibility_generations
  where drive_id = v_drive.id
    and institution_id = v_inst
    and rule_version = v_rule.rule_version;

  if not found then
    raise exception 'PLACEMENT_REGISTRATION_ELIGIBILITY_STALE';
  end if;

  select * into v_snapshot
  from public.placement_eligibility_snapshots
  where drive_id = v_drive.id
    and institution_id = v_inst
    and student_id = v_student.id
    and rule_version = v_rule.rule_version
    and eligible = true;

  if not found then
    raise exception 'PLACEMENT_REGISTRATION_NOT_ELIGIBLE';
  end if;

  select * into v_existing
  from public.placement_registrations
  where drive_id = v_drive.id
    and student_id = v_student.id;

  if found then
    raise exception 'PLACEMENT_REGISTRATION_ALREADY_RESPONDED';
  end if;

  v_action := case p_response
    when 'REGISTERED' then 'PLACEMENT_DRIVE_REGISTERED'
    when 'NOT_INTERESTED' then 'PLACEMENT_DRIVE_NOT_INTERESTED'
    else null
  end;
  if v_action is null then
    raise exception 'PLACEMENT_REGISTRATION_INVALID_RESPONSE';
  end if;

  insert into public.placement_registrations (
    institution_id,
    drive_id,
    student_id,
    eligibility_generation_id,
    status,
    responded_at
  ) values (
    v_inst,
    v_drive.id,
    v_student.id,
    v_generation.id,
    p_response,
    v_now
  )
  returning * into v_registration;

  perform public.placement_registration_write_required_audit(
    v_action,
    v_registration.id,
    null,
    jsonb_build_object(
      'registration_id', v_registration.id,
      'drive_id', v_registration.drive_id,
      'student_id', v_registration.student_id,
      'eligibility_generation_id', v_registration.eligibility_generation_id,
      'status', v_registration.status,
      'responded_at', v_registration.responded_at
    ),
    null
  );

  return jsonb_build_object(
    'id', v_registration.id,
    'institution_id', v_registration.institution_id,
    'drive_id', v_registration.drive_id,
    'student_id', v_registration.student_id,
    'eligibility_generation_id', v_registration.eligibility_generation_id,
    'status', v_registration.status,
    'responded_at', v_registration.responded_at,
    'created_at', v_registration.created_at,
    'updated_at', v_registration.updated_at
  );
end;
$$;

revoke all on function public.respond_to_placement_drive(uuid, text) from public, anon;
grant execute on function public.respond_to_placement_drive(uuid, text) to authenticated;

comment on function public.respond_to_placement_drive(uuid, text) is
  'SECURITY DEFINER. Active STUDENT only. Derives student and institution from auth.uid(). OPEN drive + registration window + current eligible snapshot required. One response per student per drive. Registration + required audit are one transaction.';

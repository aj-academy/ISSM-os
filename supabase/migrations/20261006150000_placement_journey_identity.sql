-- Placement journey identity.
-- Additive. Does not edit applied migrations.
-- Does not insert auth.users, public.users, or student_profiles.
-- Academic-linked identities use the existing student_profiles.id as their primary key,
-- so current journey rows keep the same student_id value.
-- Placement-owned qualifications with a null student_id each receive one new identity.

create table public.placement_student_identities (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  student_profile_id uuid unique references public.student_profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint placement_student_identities_id_institution_key unique (id, institution_id)
);

comment on table public.placement_student_identities is
  'Canonical Placement journey identity. Not an Academic student master. student_profile_id is the optional Academic link. Owned students keep it null.';

comment on column public.placement_student_identities.student_profile_id is
  'Same-institution student_profiles.id when this person has an Academic identity. Null for a Placement-owned student. One identity per profile.';

create index placement_student_identities_institution_idx
  on public.placement_student_identities (institution_id);

create trigger placement_student_identities_set_updated_at
before update on public.placement_student_identities
for each row execute function public.set_updated_at();

create or replace function public.placement_student_identities_assert_institution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile_institution uuid;
begin
  if new.student_profile_id is null then
    return new;
  end if;
  select sp.institution_id into v_profile_institution
  from public.student_profiles sp
  where sp.id = new.student_profile_id;
  if not found or v_profile_institution is distinct from new.institution_id then
    raise exception 'PLACEMENT_IDENTITY_CROSS_INSTITUTION';
  end if;
  return new;
end;
$$;

create trigger placement_student_identities_assert_institution
before insert or update of institution_id, student_profile_id
on public.placement_student_identities
for each row execute function public.placement_student_identities_assert_institution();

revoke all on table public.placement_student_identities from public, anon, authenticated;
grant select on table public.placement_student_identities to authenticated;
alter table public.placement_student_identities enable row level security;
alter table public.placement_student_identities force row level security;

create policy placement_student_identities_select_operator
on public.placement_student_identities
for select to authenticated
using (
  public.current_app_user_is_active()
  and (public.is_super_admin() or public.is_placement_operator())
  and institution_id = public.current_app_user_institution_id()
);

alter table public.placement_student_qualifications
  add column placement_identity_id uuid;

comment on column public.placement_student_qualifications.placement_identity_id is
  'Placement journey identity for this qualification row. student_id remains the optional Academic profile link.';

comment on column public.placement_student_import_rows.student_id is
  'Academic profile match for an import preview. Not the Placement journey identity.';

do $backfill$
declare
  v_missing integer;
  v_owned record;
  v_identity uuid;
begin
  select count(*)::integer into v_missing
  from (
    select institution_id, student_id from public.placement_eligibility_snapshots
    union
    select institution_id, student_id from public.placement_candidate_inclusions
    union
    select institution_id, student_id from public.placement_registrations
    union
    select institution_id, student_id from public.placement_drive_attendance
    union
    select institution_id, student_id from public.placement_assessment_participants
    union
    select institution_id, student_id from public.placement_assessment_results
    union
    select institution_id, student_id from public.placement_selection_candidates
    union
    select institution_id, student_id from public.placement_selection_decisions
    union
    select institution_id, student_id from public.placement_interview_appointments
    union
    select institution_id, student_id from public.placement_final_selection_results
    union
    select institution_id, student_id from public.placement_offers
    union
    select institution_id, student_id from public.placement_joinings
    union
    select institution_id, student_id
    from public.placement_student_qualifications
    where student_id is not null
  ) src
  where not exists (
    select 1
    from public.student_profiles sp
    where sp.id = src.student_id
      and sp.institution_id = src.institution_id
  );
  if v_missing > 0 then
    raise exception 'PLACEMENT_IDENTITY_BACKFILL_UNMAPPED';
  end if;

  insert into public.placement_student_identities (id, institution_id, student_profile_id)
  select distinct sp.id, sp.institution_id, sp.id
  from public.student_profiles sp
  join (
    select institution_id, student_id from public.placement_eligibility_snapshots
    union
    select institution_id, student_id from public.placement_candidate_inclusions
    union
    select institution_id, student_id from public.placement_registrations
    union
    select institution_id, student_id from public.placement_drive_attendance
    union
    select institution_id, student_id from public.placement_assessment_participants
    union
    select institution_id, student_id from public.placement_assessment_results
    union
    select institution_id, student_id from public.placement_selection_candidates
    union
    select institution_id, student_id from public.placement_selection_decisions
    union
    select institution_id, student_id from public.placement_interview_appointments
    union
    select institution_id, student_id from public.placement_final_selection_results
    union
    select institution_id, student_id from public.placement_offers
    union
    select institution_id, student_id from public.placement_joinings
    union
    select institution_id, student_id
    from public.placement_student_qualifications
    where student_id is not null
  ) src
    on src.student_id = sp.id
   and src.institution_id = sp.institution_id;

  update public.placement_student_qualifications q
  set placement_identity_id = i.id
  from public.placement_student_identities i
  where q.student_id is not null
    and i.student_profile_id = q.student_id
    and i.institution_id = q.institution_id;

  for v_owned in
    select id, institution_id
    from public.placement_student_qualifications
    where student_id is null
    order by id
  loop
    v_identity := gen_random_uuid();
    insert into public.placement_student_identities (id, institution_id, student_profile_id)
    values (v_identity, v_owned.institution_id, null);
    update public.placement_student_qualifications
    set placement_identity_id = v_identity
    where id = v_owned.id
      and student_id is null
      and placement_identity_id is null;
    if not found then
      raise exception 'PLACEMENT_IDENTITY_BACKFILL_INCOMPLETE';
    end if;
  end loop;

  if exists (
    select 1
    from public.placement_student_qualifications
    where placement_identity_id is null
  ) then
    raise exception 'PLACEMENT_IDENTITY_BACKFILL_INCOMPLETE';
  end if;

  if exists (
    select 1
    from (
      select institution_id, student_id from public.placement_eligibility_snapshots
      union all
      select institution_id, student_id from public.placement_candidate_inclusions
      union all
      select institution_id, student_id from public.placement_registrations
      union all
      select institution_id, student_id from public.placement_drive_attendance
      union all
      select institution_id, student_id from public.placement_assessment_participants
      union all
      select institution_id, student_id from public.placement_assessment_results
      union all
      select institution_id, student_id from public.placement_selection_candidates
      union all
      select institution_id, student_id from public.placement_selection_decisions
      union all
      select institution_id, student_id from public.placement_interview_appointments
      union all
      select institution_id, student_id from public.placement_final_selection_results
      union all
      select institution_id, student_id from public.placement_offers
      union all
      select institution_id, student_id from public.placement_joinings
    ) journey
    where not exists (
      select 1
      from public.placement_student_identities i
      where i.id = journey.student_id
        and i.institution_id = journey.institution_id
        and i.student_profile_id = journey.student_id
    )
  ) then
    raise exception 'PLACEMENT_IDENTITY_BACKFILL_INCOMPLETE';
  end if;
end;
$backfill$;

alter table public.placement_student_qualifications
  alter column placement_identity_id set not null;

alter table public.placement_student_qualifications
  add constraint placement_student_qualifications_identity_key unique (placement_identity_id);

alter table public.placement_student_qualifications
  add constraint placement_student_qualifications_identity_institution_fkey
  foreign key (placement_identity_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_eligibility_snapshots
  drop constraint if exists placement_eligibility_snapshots_student_id_fkey;
alter table public.placement_eligibility_snapshots
  add constraint placement_eligibility_snapshots_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_candidate_inclusions
  drop constraint if exists placement_candidate_inclusions_student_id_fkey;
alter table public.placement_candidate_inclusions
  drop constraint if exists placement_candidate_inclusions_student_institution_fkey;
alter table public.placement_candidate_inclusions
  add constraint placement_candidate_inclusions_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_registrations
  drop constraint if exists placement_registrations_student_id_fkey;
alter table public.placement_registrations
  drop constraint if exists placement_registrations_student_institution_fkey;
alter table public.placement_registrations
  add constraint placement_registrations_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_drive_attendance
  drop constraint if exists placement_drive_attendance_student_id_fkey;
alter table public.placement_drive_attendance
  drop constraint if exists placement_drive_attendance_student_institution_fkey;
alter table public.placement_drive_attendance
  add constraint placement_drive_attendance_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_assessment_participants
  drop constraint if exists placement_assessment_participants_student_id_fkey;
alter table public.placement_assessment_participants
  drop constraint if exists placement_assessment_participants_student_institution_fkey;
alter table public.placement_assessment_participants
  add constraint placement_assessment_participants_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_assessment_results
  drop constraint if exists placement_assessment_results_student_id_fkey;
alter table public.placement_assessment_results
  drop constraint if exists placement_assessment_results_student_institution_fkey;
alter table public.placement_assessment_results
  add constraint placement_assessment_results_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_selection_candidates
  drop constraint if exists placement_selection_candidates_student_id_fkey;
alter table public.placement_selection_candidates
  add constraint placement_selection_candidates_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_selection_decisions
  drop constraint if exists placement_selection_decisions_student_id_fkey;
alter table public.placement_selection_decisions
  add constraint placement_selection_decisions_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_interview_appointments
  drop constraint if exists placement_interview_appointments_student_id_fkey;
alter table public.placement_interview_appointments
  add constraint placement_interview_appointments_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_final_selection_results
  drop constraint if exists placement_final_selection_results_student_id_fkey;
alter table public.placement_final_selection_results
  add constraint placement_final_selection_results_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_offers
  drop constraint if exists placement_offers_student_id_fkey;
alter table public.placement_offers
  add constraint placement_offers_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;

alter table public.placement_joinings
  drop constraint if exists placement_joinings_student_id_fkey;
alter table public.placement_joinings
  add constraint placement_joinings_student_identity_fkey
  foreign key (student_id, institution_id)
  references public.placement_student_identities (id, institution_id)
  on delete restrict;


create or replace function public.lookup_placement_journey_identity(
  p_institution_id uuid,
  p_ref uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if p_institution_id is null or p_ref is null then
    return null;
  end if;
  if exists (
    select 1
    from public.placement_student_identities i
    where i.id = p_ref
      and i.institution_id is distinct from p_institution_id
  ) or exists (
    select 1
    from public.student_profiles sp
    where sp.id = p_ref
      and sp.institution_id is distinct from p_institution_id
  ) or exists (
    select 1
    from public.placement_student_qualifications q
    where q.id = p_ref
      and q.institution_id is distinct from p_institution_id
  ) then
    raise exception 'PLACEMENT_IDENTITY_CROSS_INSTITUTION';
  end if;

  select i.id into v_id
  from public.placement_student_identities i
  where i.id = p_ref
    and i.institution_id = p_institution_id;
  if found then
    return v_id;
  end if;

  select i.id into v_id
  from public.placement_student_identities i
  where i.student_profile_id = p_ref
    and i.institution_id = p_institution_id;
  if found then
    return v_id;
  end if;

  select q.placement_identity_id into v_id
  from public.placement_student_qualifications q
  where q.id = p_ref
    and q.institution_id = p_institution_id;
  return v_id;
end;
$$;

revoke all on function public.lookup_placement_journey_identity(uuid, uuid) from public, anon, authenticated;

comment on function public.lookup_placement_journey_identity(uuid, uuid) is
  'SECURITY DEFINER. Read-only resolution of a Placement identity id, an Academic profile id, or an owned qualification row to the same-institution journey identity. Does not insert an identity.';

create or replace function public.resolve_placement_journey_identity(
  p_institution_id uuid,
  p_ref uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  v_id := public.lookup_placement_journey_identity(p_institution_id, p_ref);
  if v_id is not null then
    return v_id;
  end if;
  if p_institution_id is null or p_ref is null then
    return null;
  end if;

  if exists (
    select 1
    from public.student_profiles sp
    where sp.id = p_ref
      and sp.institution_id = p_institution_id
  ) then
    insert into public.placement_student_identities (id, institution_id, student_profile_id)
    values (p_ref, p_institution_id, p_ref)
    on conflict (id) do nothing;
    select i.id into v_id
    from public.placement_student_identities i
    where i.institution_id = p_institution_id
      and (i.id = p_ref or i.student_profile_id = p_ref);
    return v_id;
  end if;

  return null;
end;
$$;

revoke all on function public.resolve_placement_journey_identity(uuid, uuid) from public, anon, authenticated;

comment on function public.resolve_placement_journey_identity(uuid, uuid) is
  'SECURITY DEFINER. Resolves a Placement identity, an Academic profile, or an owned qualification row to one same-institution journey identity. Creates an identity for an existing profile. Does not create profiles or auth users.';

create or replace function public.attach_placement_identity_profile(
  p_identity_id uuid,
  p_profile_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_identity public.placement_student_identities%rowtype;
  v_profile public.student_profiles%rowtype;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_IDENTITY_FORBIDDEN';
  end if;
  if not (public.is_super_admin() or public.is_placement_operator()) then
    raise exception 'PLACEMENT_IDENTITY_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_identity_id is null or p_profile_id is null then
    raise exception 'PLACEMENT_IDENTITY_NOT_FOUND';
  end if;

  select * into v_identity
  from public.placement_student_identities
  where id = p_identity_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_IDENTITY_NOT_FOUND';
  end if;
  if v_identity.student_profile_id is not null then
    if v_identity.student_profile_id = p_profile_id then
      return jsonb_build_object('id', v_identity.id, 'student_profile_id', v_identity.student_profile_id);
    end if;
    raise exception 'PLACEMENT_IDENTITY_ALREADY_LINKED';
  end if;

  select * into v_profile
  from public.student_profiles
  where id = p_profile_id
    and institution_id = v_inst;
  if not found then
    raise exception 'PLACEMENT_IDENTITY_CROSS_INSTITUTION';
  end if;
  if exists (
    select 1
    from public.placement_student_identities other
    where other.student_profile_id = v_profile.id
      and other.id is distinct from v_identity.id
  ) then
    raise exception 'PLACEMENT_IDENTITY_DUPLICATE';
  end if;

  update public.placement_student_identities
  set student_profile_id = v_profile.id
  where id = v_identity.id
    and institution_id = v_inst
  returning * into v_identity;

  update public.placement_student_qualifications
  set student_id = v_profile.id
  where placement_identity_id = v_identity.id
    and institution_id = v_inst
    and student_id is null;

  return jsonb_build_object(
    'id', v_identity.id,
    'student_profile_id', v_identity.student_profile_id
  );
end;
$$;

revoke all on function public.attach_placement_identity_profile(uuid, uuid) from public, anon;
grant execute on function public.attach_placement_identity_profile(uuid, uuid) to authenticated;

comment on function public.attach_placement_identity_profile(uuid, uuid) is
  'SECURITY DEFINER. Attaches an existing same-institution student profile to an unlinked Placement identity. Identity id stays unchanged. Historical journey student_id values stay unchanged. If another identity already owns that profile, raises PLACEMENT_IDENTITY_DUPLICATE and does not merge journey rows.';

create or replace function public.placement_student_owns_journey_identity(
  p_student_id uuid,
  p_institution_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.placement_student_identities i
    join public.student_profiles sp
      on sp.id = i.student_profile_id
     and sp.institution_id = i.institution_id
    where i.id = p_student_id
      and i.institution_id = p_institution_id
      and sp.user_id = auth.uid()
  );
$$;

revoke all on function public.placement_student_owns_journey_identity(uuid, uuid) from public, anon;
grant execute on function public.placement_student_owns_journey_identity(uuid, uuid) to authenticated;

create or replace function public.placement_qualifications_assign_identity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_identity uuid;
begin
  if new.placement_identity_id is not null then
    return new;
  end if;
  if new.student_id is not null then
    v_identity := public.resolve_placement_journey_identity(new.institution_id, new.student_id);
    if v_identity is null then
      raise exception 'PLACEMENT_IDENTITY_NOT_FOUND';
    end if;
    new.placement_identity_id := v_identity;
    return new;
  end if;
  v_identity := gen_random_uuid();
  insert into public.placement_student_identities (id, institution_id, student_profile_id)
  values (v_identity, new.institution_id, null);
  new.placement_identity_id := v_identity;
  return new;
end;
$$;

create trigger placement_qualifications_assign_identity
before insert on public.placement_student_qualifications
for each row execute function public.placement_qualifications_assign_identity();

create or replace function public.placement_journey_identity_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_identity uuid;
begin
  v_identity := public.resolve_placement_journey_identity(new.institution_id, new.student_id);
  if v_identity is null then
    raise exception 'PLACEMENT_IDENTITY_NOT_FOUND';
  end if;
  new.student_id := v_identity;
  return new;
end;
$$;

create trigger placement_eligibility_snapshots_identity_guard
before insert or update of student_id, institution_id on public.placement_eligibility_snapshots
for each row execute function public.placement_journey_identity_guard();
create trigger placement_candidate_inclusions_identity_guard
before insert or update of student_id, institution_id on public.placement_candidate_inclusions
for each row execute function public.placement_journey_identity_guard();
create trigger placement_registrations_identity_guard
before insert or update of student_id, institution_id on public.placement_registrations
for each row execute function public.placement_journey_identity_guard();
create trigger placement_drive_attendance_identity_guard
before insert or update of student_id, institution_id on public.placement_drive_attendance
for each row execute function public.placement_journey_identity_guard();
create trigger placement_assessment_participants_identity_guard
before insert or update of student_id, institution_id on public.placement_assessment_participants
for each row execute function public.placement_journey_identity_guard();
create trigger placement_assessment_results_identity_guard
before insert or update of student_id, institution_id on public.placement_assessment_results
for each row execute function public.placement_journey_identity_guard();
create trigger placement_selection_candidates_identity_guard
before insert or update of student_id, institution_id on public.placement_selection_candidates
for each row execute function public.placement_journey_identity_guard();
create trigger placement_selection_decisions_identity_guard
before insert or update of student_id, institution_id on public.placement_selection_decisions
for each row execute function public.placement_journey_identity_guard();
create trigger placement_interview_appointments_identity_guard
before insert or update of student_id, institution_id on public.placement_interview_appointments
for each row execute function public.placement_journey_identity_guard();
create trigger placement_final_selection_results_identity_guard
before insert or update of student_id, institution_id on public.placement_final_selection_results
for each row execute function public.placement_journey_identity_guard();
create trigger placement_offers_identity_guard
before insert or update of student_id, institution_id on public.placement_offers
for each row execute function public.placement_journey_identity_guard();
create trigger placement_joinings_identity_guard
before insert or update of student_id, institution_id on public.placement_joinings
for each row execute function public.placement_journey_identity_guard();

create or replace function public.include_placement_candidate(
  p_drive_id uuid,
  p_student_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_drive public.placement_drives%rowtype;
  v_identity uuid;
  v_row public.placement_candidate_inclusions%rowtype;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_CANDIDATE_FORBIDDEN';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_CANDIDATE_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_drive_id is null or p_student_id is null then
    raise exception 'PLACEMENT_CANDIDATE_NOT_FOUND';
  end if;

  select * into v_drive
  from public.placement_drives
  where id = p_drive_id
    and institution_id = v_inst;
  if not found or v_drive.status in ('COMPLETED', 'CANCELLED') then
    raise exception 'PLACEMENT_CANDIDATE_NOT_FOUND';
  end if;

  v_identity := public.resolve_placement_journey_identity(v_inst, p_student_id);
  if v_identity is null then
    raise exception 'PLACEMENT_CANDIDATE_NOT_FOUND';
  end if;
  if exists (
    select 1
    from public.placement_student_identities i
    join public.student_profiles sp on sp.id = i.student_profile_id
    where i.id = v_identity
      and i.institution_id = v_inst
      and sp.status is distinct from 'ACTIVE'
  ) then
    raise exception 'PLACEMENT_CANDIDATE_NOT_FOUND';
  end if;

  if exists (
    select 1
    from public.placement_candidate_inclusions
    where drive_id = v_drive.id
      and institution_id = v_inst
      and student_id = v_identity
  ) then
    raise exception 'PLACEMENT_CANDIDATE_DUPLICATE';
  end if;

  insert into public.placement_candidate_inclusions (
    institution_id, drive_id, student_id, created_by
  ) values (
    v_inst, v_drive.id, v_identity, auth.uid()
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'drive_id', v_row.drive_id,
    'student_id', v_row.student_id
  );
end;
$$;

revoke all on function public.include_placement_candidate(uuid, uuid) from public, anon;
grant execute on function public.include_placement_candidate(uuid, uuid) to authenticated;

create or replace function public.add_placement_drive_participant(
  p_drive_id uuid,
  p_student_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_drive public.placement_drives%rowtype;
  v_identity uuid;
  v_rule public.placement_eligibility_rules%rowtype;
  v_generation public.placement_eligibility_generations%rowtype;
  v_existing public.placement_registrations%rowtype;
  v_registration public.placement_registrations%rowtype;
  v_now timestamptz;
  v_in_snapshot boolean;
  v_generation_id uuid;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_PARTICIPANT_FORBIDDEN';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_PARTICIPANT_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_drive_id is null or p_student_id is null then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_FOUND';
  end if;

  select * into v_drive
  from public.placement_drives
  where id = p_drive_id
    and institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_FOUND';
  end if;
  if v_drive.status <> 'OPEN' then
    raise exception 'PLACEMENT_PARTICIPANT_DRIVE_NOT_OPEN';
  end if;

  v_identity := public.resolve_placement_journey_identity(v_inst, p_student_id);
  if v_identity is null then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_FOUND';
  end if;

  v_in_snapshot := false;
  v_generation_id := null;
  select * into v_rule
  from public.placement_eligibility_rules
  where drive_id = v_drive.id
    and institution_id = v_inst
  order by rule_version desc
  limit 1;
  if found then
    select * into v_generation
    from public.placement_eligibility_generations
    where drive_id = v_drive.id
      and institution_id = v_inst
      and rule_version = v_rule.rule_version;
    if found then
      v_in_snapshot := exists (
        select 1
        from public.placement_eligibility_snapshots s
        where s.drive_id = v_drive.id
          and s.institution_id = v_inst
          and s.student_id = v_identity
          and s.rule_version = v_rule.rule_version
          and s.eligible = true
      );
      if v_in_snapshot then
        v_generation_id := v_generation.id;
      end if;
    end if;
  end if;

  if v_drive.application_audience is distinct from 'OPEN' then
    if not v_in_snapshot and not exists (
      select 1
      from public.placement_candidate_inclusions i
      where i.drive_id = v_drive.id
        and i.institution_id = v_inst
        and i.student_id = v_identity
    ) then
      raise exception 'PLACEMENT_PARTICIPANT_NOT_CANDIDATE';
    end if;
  elsif not v_in_snapshot and not exists (
    select 1
    from public.placement_candidate_inclusions i
    where i.drive_id = v_drive.id
      and i.institution_id = v_inst
      and i.student_id = v_identity
  ) then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_CANDIDATE';
  end if;

  select * into v_existing
  from public.placement_registrations
  where drive_id = v_drive.id
    and student_id = v_identity;
  if found and v_existing.status = 'NOT_INTERESTED' then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_INTERESTED';
  end if;
  if found then
    raise exception 'PLACEMENT_PARTICIPANT_DUPLICATE';
  end if;

  v_now := now();
  insert into public.placement_registrations (
    institution_id, drive_id, student_id, eligibility_generation_id, status, responded_at
  ) values (
    v_inst, v_drive.id, v_identity, v_generation_id, 'REGISTERED', v_now
  )
  returning * into v_registration;

  insert into public.audit_logs (
    institution_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_json, after_json, reason, metadata
  ) values (
    v_inst,
    auth.uid(),
    case when public.is_placements_admin() then 'MODULE_ADMIN' else 'PLACEMENT_COORDINATOR' end,
    'PLACEMENT_DRIVE_REGISTERED',
    'PLACEMENT_REGISTRATION',
    v_registration.id,
    null,
    jsonb_build_object(
      'registration_id', v_registration.id,
      'drive_id', v_registration.drive_id,
      'student_id', v_registration.student_id,
      'status', v_registration.status,
      'eligibility_generation_id', v_registration.eligibility_generation_id,
      'source', 'placement_staff'
    ),
    null,
    jsonb_build_object('source', 'add_placement_drive_participant')
  );

  return jsonb_build_object(
    'id', v_registration.id,
    'drive_id', v_registration.drive_id,
    'student_id', v_registration.student_id,
    'status', v_registration.status,
    'eligibility_generation_id', v_registration.eligibility_generation_id
  );
end;
$$;

revoke all on function public.add_placement_drive_participant(uuid, uuid) from public, anon;
grant execute on function public.add_placement_drive_participant(uuid, uuid) to authenticated;

comment on function public.add_placement_drive_participant(uuid, uuid) is
  'SECURITY DEFINER. Active placement operator, caller institution only. Drive must be OPEN. Student reference resolves to one Placement identity that is a current eligible snapshot or a manual inclusion. Manual inclusion stores a null generation id. Does not check the student registration window. Does not write eligibility.';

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
  v_profile public.student_profiles%rowtype;
  v_identity uuid;
  v_drive public.placement_drives%rowtype;
  v_rule public.placement_eligibility_rules%rowtype;
  v_generation public.placement_eligibility_generations%rowtype;
  v_existing public.placement_registrations%rowtype;
  v_registration public.placement_registrations%rowtype;
  v_action text;
  v_now timestamptz;
  v_allowed boolean;
  v_generation_id uuid;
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
  if v_inst is null or p_drive_id is null then
    raise exception 'PLACEMENT_REGISTRATION_INVALID_RESPONSE';
  end if;
  if p_response is null or p_response not in ('REGISTERED', 'NOT_INTERESTED') then
    raise exception 'PLACEMENT_REGISTRATION_INVALID_RESPONSE';
  end if;

  select * into v_profile
  from public.student_profiles
  where user_id = auth.uid()
    and institution_id = v_inst;
  if not found or v_profile.status is distinct from 'ACTIVE' then
    raise exception 'PLACEMENT_REGISTRATION_STUDENT_NOT_FOUND';
  end if;
  v_identity := public.resolve_placement_journey_identity(v_inst, v_profile.id);
  if v_identity is null then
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
  if v_drive.registration_opens_at is null or v_drive.registration_deadline is null then
    raise exception 'PLACEMENT_REGISTRATION_NOT_OPEN';
  end if;
  if v_now < v_drive.registration_opens_at then
    raise exception 'PLACEMENT_REGISTRATION_NOT_OPEN';
  end if;
  if v_now > v_drive.registration_deadline then
    raise exception 'PLACEMENT_REGISTRATION_CLOSED';
  end if;

  v_generation_id := null;
  if v_drive.application_audience is distinct from 'OPEN' then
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

    v_allowed := exists (
      select 1
      from public.placement_eligibility_snapshots s
      where s.drive_id = v_drive.id
        and s.institution_id = v_inst
        and s.student_id = v_identity
        and s.rule_version = v_rule.rule_version
        and s.eligible = true
    ) or exists (
      select 1
      from public.placement_candidate_inclusions i
      where i.drive_id = v_drive.id
        and i.institution_id = v_inst
        and i.student_id = v_identity
    );
    if not v_allowed then
      raise exception 'PLACEMENT_REGISTRATION_NOT_ELIGIBLE';
    end if;
    v_generation_id := v_generation.id;
  end if;

  select * into v_existing
  from public.placement_registrations
  where drive_id = v_drive.id
    and student_id = v_identity;
  if found then
    raise exception 'PLACEMENT_REGISTRATION_ALREADY_RESPONDED';
  end if;

  v_action := case p_response
    when 'REGISTERED' then 'PLACEMENT_DRIVE_REGISTERED'
    when 'NOT_INTERESTED' then 'PLACEMENT_DRIVE_NOT_INTERESTED'
    else null
  end;

  insert into public.placement_registrations (
    institution_id, drive_id, student_id, eligibility_generation_id, status, responded_at
  ) values (
    v_inst, v_drive.id, v_identity, v_generation_id, p_response, v_now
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

comment on function public.respond_to_placement_drive(uuid, text) is
  'SECURITY DEFINER. Authenticated active student only. Uses the caller Placement identity. RESTRICTED drives require current eligibility or the caller inclusion and store that generation id. OPEN drives accept the same-institution student with a null generation id when none exists. Registration window is unchanged. Does not write eligibility or inclusions.';

revoke all on function public.respond_to_placement_drive(uuid, text) from public, anon;
grant execute on function public.respond_to_placement_drive(uuid, text) to authenticated;

create or replace function public.list_placement_candidate_pool(p_drive_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_version integer;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_drive_id is null then
    return '[]'::jsonb;
  end if;
  if not exists (
    select 1 from public.placement_drives d
    where d.id = p_drive_id and d.institution_id = v_inst
  ) then
    return '[]'::jsonb;
  end if;
  select g.rule_version into v_version
  from public.placement_eligibility_generations g
  where g.drive_id = p_drive_id and g.institution_id = v_inst
  order by g.rule_version desc
  limit 1;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'student_id', pool.student_id,
      'register_number', pool.register_number,
      'full_name', pool.full_name,
      'programme_name', pool.programme_name
    ) order by pool.full_name, pool.register_number)
    from (
      select
        s.student_id,
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name,
        pr.name as programme_name
      from public.placement_eligibility_snapshots s
      join public.placement_student_identities i
        on i.id = s.student_id and i.institution_id = s.institution_id
      left join public.student_profiles sp on sp.id = i.student_profile_id
      left join public.placement_student_qualifications q on q.placement_identity_id = i.id
      left join public.programmes pr
        on pr.id = case
          when s.academic_snapshot->>'programme_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            then (s.academic_snapshot->>'programme_id')::uuid
          else null
        end
       and pr.institution_id = s.institution_id
      where s.drive_id = p_drive_id
        and s.institution_id = v_inst
        and s.eligible = true
        and v_version is not null
        and s.rule_version = v_version
      union
      select
        inc.student_id,
        coalesce(sp.register_number, ''),
        coalesce(sp.full_name, q.full_name, ''),
        (
          select pr2.name
          from public.student_academic_enrolments e
          join public.programmes pr2 on pr2.id = e.programme_id and pr2.institution_id = e.institution_id
          where e.student_profile_id = i.student_profile_id
            and e.institution_id = inc.institution_id
            and e.status = 'ACTIVE'
          order by e.updated_at desc nulls last
          limit 1
        )
      from public.placement_candidate_inclusions inc
      join public.placement_student_identities i
        on i.id = inc.student_id and i.institution_id = inc.institution_id
      left join public.student_profiles sp on sp.id = i.student_profile_id
      left join public.placement_student_qualifications q on q.placement_identity_id = i.id
      where inc.drive_id = p_drive_id
        and inc.institution_id = v_inst
        and not exists (
          select 1 from public.placement_eligibility_snapshots s2
          where s2.drive_id = inc.drive_id
            and s2.institution_id = inc.institution_id
            and s2.student_id = inc.student_id
            and s2.eligible = true
            and v_version is not null
            and s2.rule_version = v_version
        )
    ) pool
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_placement_candidate_pool(uuid) from public, anon;
grant execute on function public.list_placement_candidate_pool(uuid) to authenticated;

create or replace function public.list_placement_student_dataset()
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
    or not public.is_placement_operator() then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(row_data order by row_data->>'name')
    from (
      select jsonb_build_object(
        'studentId', i.id,
        'name', coalesce(sp.full_name, q.full_name),
        'campus', q.campus,
        'year', q.study_year,
        'specialization', q.specialization,
        'section', q.section_name,
        'tenthPercentage', q.tenth_percentage,
        'twelfthPercentage', q.twelfth_percentage,
        'ugDegree', q.ug_degree,
        'ugCollege', q.ug_college,
        'ugCgpa', q.ug_cgpa,
        'ugPercentage', q.ug_percentage,
        'mbaSemester1', q.mba_semester_1,
        'mbaSemester2', q.mba_semester_2,
        'mbaSemester3', q.mba_semester_3,
        'mbaSemester4', q.mba_semester_4
      ) as row_data
      from public.placement_student_qualifications q
      join public.placement_student_identities i
        on i.id = q.placement_identity_id
       and i.institution_id = q.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
       and sp.institution_id = i.institution_id
      where q.institution_id = v_inst
    ) rows
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_placement_student_dataset() from public, anon;
grant execute on function public.list_placement_student_dataset() to authenticated;

create or replace function public.list_placement_academic_student_identities()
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
    or not public.is_placement_operator() then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(row_data order by row_data->>'full_name')
    from (
      select jsonb_build_object(
        'student_id', i.id,
        'full_name', sp.full_name,
        'register_number', sp.register_number,
        'official_email', sp.official_email,
        'institution_short_name', inst.short_name,
        'campus', q.campus,
        'record_kind', 'academic'
      ) as row_data
      from public.placement_student_identities i
      join public.student_profiles sp
        on sp.id = i.student_profile_id
       and sp.institution_id = i.institution_id
      join public.institutions inst on inst.id = sp.institution_id
      left join public.placement_student_qualifications q
        on q.placement_identity_id = i.id
      where i.institution_id = v_inst
        and sp.status = 'ACTIVE'
      union all
      select jsonb_build_object(
        'student_id', i.id,
        'full_name', q.full_name,
        'register_number', '',
        'official_email', '',
        'institution_short_name', '',
        'campus', q.campus,
        'record_kind', 'placement'
      )
      from public.placement_student_identities i
      join public.placement_student_qualifications q
        on q.placement_identity_id = i.id
       and q.institution_id = i.institution_id
      where i.institution_id = v_inst
        and i.student_profile_id is null
    ) rows
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_placement_academic_student_identities() from public, anon;
grant execute on function public.list_placement_academic_student_identities() to authenticated;

create or replace function public.upsert_placement_selection_decision(
  p_stage_id uuid,
  p_student_id uuid,
  p_decision text,
  p_remarks text default null,
  p_reason text default null,
  p_gd_group_code text default null,
  p_ensure_company_shortlist boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_stage public.placement_selection_stages%rowtype;
  v_candidate public.placement_selection_candidates%rowtype;
  v_before public.placement_selection_decisions%rowtype;
  v_row public.placement_selection_decisions%rowtype;
  v_decision text;
  v_remarks text;
  v_group text;
  v_identity uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_SELECTION_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_SELECTION_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_SELECTION_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  v_decision := nullif(btrim(coalesce(p_decision, '')), '');
  v_remarks := nullif(btrim(coalesce(p_remarks, '')), '');
  v_group := nullif(btrim(coalesce(p_gd_group_code, '')), '');
  if v_inst is null or p_stage_id is null or p_student_id is null or v_decision is null then
    raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end if;
  if v_decision not in (
    'PENDING', 'PROGRESSED', 'NOT_PROGRESSED', 'ON_HOLD', 'ABSENT', 'WITHDRAWN'
  ) then
    raise exception 'PLACEMENT_SELECTION_VALIDATION';
  end if;

  select * into v_stage
  from public.placement_selection_stages s
  where s.id = p_stage_id
    and s.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_SELECTION_NOT_FOUND';
  end if;
  if v_stage.status not in ('OPEN', 'RESULTS_DRAFT') then
    raise exception 'PLACEMENT_SELECTION_INVALID_TRANSITION';
  end if;

  v_identity := public.resolve_placement_journey_identity(v_inst, p_student_id);
  if v_identity is null then
    raise exception 'PLACEMENT_SELECTION_PARTICIPANT_NOT_FOUND';
  end if;

  select * into v_candidate
  from public.placement_selection_candidates c
  where c.stage_id = p_stage_id
    and c.student_id = v_identity
    and c.institution_id = v_inst
  for update;

  if not found then
    if coalesce(p_ensure_company_shortlist, false) then
      begin
        insert into public.placement_selection_candidates (
          institution_id, stage_id, drive_id, student_id, source, source_ref_id,
          gd_group_code, created_by
        ) values (
          v_inst, p_stage_id, v_stage.drive_id, v_identity, 'COMPANY_SHORTLIST', null,
          v_group, auth.uid()
        )
        returning * into v_candidate;
      exception
        when unique_violation then
          select * into v_candidate
          from public.placement_selection_candidates c
          where c.stage_id = p_stage_id
            and c.student_id = v_identity
            and c.institution_id = v_inst;
      end;
    else
      raise exception 'PLACEMENT_SELECTION_PARTICIPANT_NOT_FOUND';
    end if;
  elsif v_group is not null and v_stage.stage_type = 'GROUP_DISCUSSION' then
    update public.placement_selection_candidates
    set gd_group_code = v_group
    where id = v_candidate.id
      and institution_id = v_inst
    returning * into v_candidate;
  end if;

  select * into v_before
  from public.placement_selection_decisions d
  where d.stage_id = p_stage_id
    and d.student_id = v_identity
    and d.institution_id = v_inst
  for update;

  if found then
    if v_before.decision is distinct from v_decision
       and nullif(btrim(coalesce(p_reason, '')), '') is null
       and v_before.decision <> 'PENDING'
    then
      raise exception 'PLACEMENT_SELECTION_CORRECTION_REASON_REQUIRED';
    end if;

    update public.placement_selection_decisions
    set
      decision = v_decision,
      remarks = v_remarks,
      updated_by = auth.uid(),
      correction_reason = case
        when v_before.decision is distinct from v_decision
             and v_before.decision <> 'PENDING'
        then nullif(btrim(coalesce(p_reason, '')), '')
        else v_before.correction_reason
      end
    where id = v_before.id
      and institution_id = v_inst
    returning * into v_row;
  else
    insert into public.placement_selection_decisions (
      institution_id, stage_id, candidate_id, student_id, decision, remarks,
      entered_by, updated_by, correction_reason
    ) values (
      v_inst, p_stage_id, v_candidate.id, v_identity, v_decision, v_remarks,
      auth.uid(), auth.uid(), null
    )
    returning * into v_row;
  end if;

  perform public.placement_selection_write_required_audit(
    'PLACEMENT_SELECTION_DECISION_UPSERTED',
    v_row.id,
    case when v_before.id is null then null else to_jsonb(v_before) end,
    to_jsonb(v_row),
    p_reason
  );

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.upsert_placement_selection_decision(uuid, uuid, text, text, text, text, boolean)
  from public, anon;
grant execute on function public.upsert_placement_selection_decision(uuid, uuid, text, text, text, text, boolean)
  to authenticated;

drop policy if exists placement_registrations_select_own_student on public.placement_registrations;
create policy placement_registrations_select_own_student
on public.placement_registrations for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and public.placement_student_owns_journey_identity(student_id, institution_id)
);

drop policy if exists placement_eligibility_snapshots_select_own_student on public.placement_eligibility_snapshots;
create policy placement_eligibility_snapshots_select_own_student
on public.placement_eligibility_snapshots for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and public.placement_student_owns_journey_identity(student_id, institution_id)
);

drop policy if exists placement_drive_attendance_select_own_student on public.placement_drive_attendance;
create policy placement_drive_attendance_select_own_student
on public.placement_drive_attendance for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and public.placement_student_owns_journey_identity(student_id, institution_id)
);

drop policy if exists placement_assessment_participants_select_own_student on public.placement_assessment_participants;
create policy placement_assessment_participants_select_own_student
on public.placement_assessment_participants for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and public.placement_student_owns_journey_identity(student_id, institution_id)
);

drop policy if exists placement_assessment_results_select_own_published_student on public.placement_assessment_results;
create policy placement_assessment_results_select_own_published_student
on public.placement_assessment_results for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and public.placement_student_owns_journey_identity(student_id, institution_id)
  and exists (
    select 1 from public.placement_assessments a
    where a.id = assessment_id
      and a.institution_id = institution_id
      and a.status = 'RESULTS_PUBLISHED'
  )
);

drop policy if exists placement_selection_candidates_select_own_student on public.placement_selection_candidates;
create policy placement_selection_candidates_select_own_student
on public.placement_selection_candidates for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and public.placement_student_owns_journey_identity(student_id, institution_id)
);

drop policy if exists placement_selection_decisions_select_own_published_student on public.placement_selection_decisions;
create policy placement_selection_decisions_select_own_published_student
on public.placement_selection_decisions for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and public.placement_student_owns_journey_identity(student_id, institution_id)
  and exists (
    select 1 from public.placement_selection_stages s
    where s.id = stage_id
      and s.institution_id = institution_id
      and s.status = 'RESULTS_PUBLISHED'
  )
);

drop policy if exists placement_offers_select_own_student on public.placement_offers;
create policy placement_offers_select_own_student
on public.placement_offers for select to authenticated
using (
  public.current_app_user_is_active()
  and public.is_student()
  and public.placement_student_owns_journey_identity(student_id, institution_id)
  and status in ('PUBLISHED','ACCEPTED','DECLINED','WITHDRAWN','EXPIRED')
);

drop policy if exists placement_joinings_select_own_student on public.placement_joinings;
create policy placement_joinings_select_own_student
on public.placement_joinings for select to authenticated
using (
  public.current_app_user_is_active()
  and public.is_student()
  and public.placement_student_owns_journey_identity(student_id, institution_id)
);

drop policy if exists placement_final_selection_results_select_own_published_student on public.placement_final_selection_results;
create policy placement_final_selection_results_select_own_published_student
on public.placement_final_selection_results for select to authenticated
using (
  public.current_app_user_is_active()
  and public.is_student()
  and public.placement_student_owns_journey_identity(student_id, institution_id)
  and exists (
    select 1 from public.placement_final_selections fs
    where fs.id = final_selection_id
      and fs.institution_id = institution_id
      and fs.status in ('PUBLISHED', 'CLOSED')
  )
);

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
  v_identity uuid;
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
  if not (public.is_super_admin() or public.is_placement_operator()) then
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

v_identity := public.resolve_placement_journey_identity(v_inst, p_student_id);
  if v_identity is null then
    raise exception 'PLACEMENT_ATTENDANCE_STUDENT_NOT_FOUND';
  end if;

  select * into v_registration
  from public.placement_registrations
  where drive_id = v_drive.id
    and student_id = v_identity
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
    and student_id = v_identity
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
      v_identity,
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
  'SECURITY DEFINER. Active global super admin or placement operator. Institution comes from current_app_user_institution_id(). Requires REGISTERED registration and Drive IN_PROGRESS. One attendance row per student per drive. Correction requires reason.';

-- ---------------------------------------------------------------------------
-- Journey reads use placement_student_identities.id.
-- A student profile is an optional academic link, not the journey key.
-- ---------------------------------------------------------------------------

create or replace function public.placement_current_student_identity_id()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_profile uuid;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    return null;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return null;
  end if;
  select sp.id into v_profile
  from public.student_profiles sp
  where sp.user_id = auth.uid()
    and sp.institution_id = v_inst
    and sp.status = 'ACTIVE';
  if v_profile is null then
    return null;
  end if;
  return public.resolve_placement_journey_identity(v_inst, v_profile);
end;
$$;

revoke all on function public.placement_current_student_identity_id() from public, anon;
grant execute on function public.placement_current_student_identity_id() to authenticated;

comment on function public.placement_current_student_identity_id() is
  'SECURITY DEFINER. Resolves the caller academic profile to the Placement journey identity. Identity id stays stable after a later profile attachment.';

create or replace function public.list_placement_journey_student_displays(
  p_identity_ids uuid[]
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
    or not public.is_placement_operator()
    or p_identity_ids is null then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'identityId', i.id,
      'studentProfileId', i.student_profile_id,
      'name', coalesce(sp.full_name, q.full_name, ''),
      'campus', q.campus,
      'specialization', q.specialization,
      'email', sp.official_email,
      'mobile', sp.mobile,
      'registerNumber', coalesce(sp.register_number, '')
    ) order by coalesce(sp.full_name, q.full_name, ''))
    from public.placement_student_identities i
    left join public.student_profiles sp
      on sp.id = i.student_profile_id
     and sp.institution_id = i.institution_id
    left join lateral (
      select qq.full_name, qq.campus, qq.specialization
      from public.placement_student_qualifications qq
      where qq.placement_identity_id = i.id
        and qq.institution_id = i.institution_id
      order by qq.updated_at desc
      limit 1
    ) q on true
    where i.institution_id = v_inst
      and i.id = any(p_identity_ids)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_placement_journey_student_displays(uuid[]) from public, anon;
grant execute on function public.list_placement_journey_student_displays(uuid[]) to authenticated;

create or replace function public.search_placement_journey_identity_ids(
  p_term text
)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_term text;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    return array[]::uuid[];
  end if;
  v_inst := public.current_app_user_institution_id();
  v_term := nullif(btrim(coalesce(p_term, '')), '');
  if v_inst is null or v_term is null then
    return array[]::uuid[];
  end if;
  v_term := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return coalesce((
    select array_agg(distinct i.id)
    from public.placement_student_identities i
    left join public.student_profiles sp
      on sp.id = i.student_profile_id
     and sp.institution_id = i.institution_id
    left join public.placement_student_qualifications q
      on q.placement_identity_id = i.id
     and q.institution_id = i.institution_id
    where i.institution_id = v_inst
      and (
        sp.full_name ilike v_term escape '\'
        or sp.register_number ilike v_term escape '\'
        or q.full_name ilike v_term escape '\'
      )
  ), array[]::uuid[]);
end;
$$;

revoke all on function public.search_placement_journey_identity_ids(text) from public, anon;
grant execute on function public.search_placement_journey_identity_ids(text) to authenticated;

drop policy if exists placement_assessments_select_own_student on public.placement_assessments;
create policy placement_assessments_select_own_student
on public.placement_assessments
for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.placement_assessment_participants p
    where p.assessment_id = placement_assessments.id
      and p.institution_id = placement_assessments.institution_id
      and public.placement_student_owns_journey_identity(p.student_id, p.institution_id)
  )
);

drop policy if exists placement_selection_stages_select_own_student on public.placement_selection_stages;
create policy placement_selection_stages_select_own_student
on public.placement_selection_stages
for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.placement_selection_candidates c
    where c.stage_id = placement_selection_stages.id
      and c.institution_id = placement_selection_stages.institution_id
      and public.placement_student_owns_journey_identity(c.student_id, c.institution_id)
  )
);

drop policy if exists placement_interview_sessions_select_own_student on public.placement_interview_sessions;
create policy placement_interview_sessions_select_own_student
on public.placement_interview_sessions
for select to authenticated
using (
  public.is_student()
  and institution_id = public.current_app_user_institution_id()
  and exists (
    select 1
    from public.placement_interview_appointments a
    where a.session_id = placement_interview_sessions.id
      and a.institution_id = placement_interview_sessions.institution_id
      and public.placement_student_owns_journey_identity(a.student_id, a.institution_id)
      and a.status in ('SCHEDULED', 'COMPLETED', 'NO_SHOW', 'CANCELLED')
  )
);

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
        coalesce(sp.register_number, '') as register_number, coalesce(sp.full_name, q.full_name, '') as full_name,
        c.company_name,
        d.title as drive_title
      from public.placement_offers o
      join public.placement_student_identities i
        on i.id = o.student_id
       and i.institution_id = o.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
        order by qq.updated_at desc
        limit 1
      ) q on true
      join public.placement_drives d
        on d.id = o.drive_id and d.institution_id = o.institution_id
      join public.placement_companies c
        on c.id = o.company_id and c.institution_id = o.institution_id
      where o.drive_id = p_drive_id and o.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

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
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name
      from public.placement_offers o
      join public.placement_student_identities i
        on i.id = o.student_id
       and i.institution_id = o.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
        order by qq.updated_at desc
        limit 1
      ) q on true
      where o.drive_id = p_drive_id and o.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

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
        coalesce(sp.register_number, '') as register_number, coalesce(sp.full_name, q.full_name, '') as full_name,
        c.company_name,
        d.title as drive_title
      from public.placement_joinings j
      join public.placement_offers o
        on o.id = j.offer_id and o.institution_id = j.institution_id
      join public.placement_student_identities i
        on i.id = j.student_id
       and i.institution_id = j.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
        order by qq.updated_at desc
        limit 1
      ) q on true
      join public.placement_drives d
        on d.id = j.drive_id and d.institution_id = j.institution_id
      join public.placement_companies c
        on c.id = j.company_id and c.institution_id = j.institution_id
      where j.drive_id = p_drive_id and j.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

create or replace function public.list_placement_final_selection_pool(
  p_final_selection_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_header public.placement_final_selections%rowtype;
  v_stage public.placement_selection_stages%rowtype;
begin
  v_inst := public.placement_final_selection_require_operator();
  if p_final_selection_id is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  select * into v_header
  from public.placement_final_selections fs
  where fs.id = p_final_selection_id
    and fs.institution_id = v_inst;
  if not found then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;

  v_stage := public.placement_final_selection_resolve_terminal_stage(v_header.drive_id, v_inst);

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        c.id as candidate_id,
        c.student_id,
        c.stage_id,
        c.drive_id,
        d.decision as p7_decision,
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name,
        r.id as result_id,
        r.status as result_status
      from public.placement_selection_candidates c
      join public.placement_selection_decisions d
        on d.candidate_id = c.id
       and d.stage_id = c.stage_id
       and d.student_id = c.student_id
       and d.institution_id = c.institution_id
      join public.placement_student_identities i
        on i.id = c.student_id
       and i.institution_id = c.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
        order by qq.updated_at desc
        limit 1
      ) q on true
      left join public.placement_final_selection_results r
        on r.final_selection_id = v_header.id
       and r.student_id = c.student_id
       and r.institution_id = c.institution_id
      where c.stage_id = v_stage.id
        and c.drive_id = v_header.drive_id
        and c.institution_id = v_inst
        and d.decision = 'PROGRESSED'
    ) x
  ), '[]'::jsonb);
end;
$$;

create or replace function public.list_placement_final_selection_result_identifiers(
  p_final_selection_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
begin
  v_inst := public.placement_final_selection_require_operator();
  if p_final_selection_id is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_VALIDATION';
  end if;

  if not exists (
    select 1
    from public.placement_final_selections fs
    where fs.id = p_final_selection_id
      and fs.institution_id = v_inst
  ) then
    raise exception 'PLACEMENT_FINAL_SELECTION_NOT_FOUND';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.register_number)
    from (
      select
        r.id as result_id,
        r.student_id,
        r.source_candidate_id as candidate_id,
        r.status,
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name
      from public.placement_final_selection_results r
      join public.placement_final_selections fs
        on fs.id = r.final_selection_id
       and fs.institution_id = r.institution_id
      join public.placement_student_identities i
        on i.id = r.student_id
       and i.institution_id = r.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
        order by qq.updated_at desc
        limit 1
      ) q on true
      where r.final_selection_id = p_final_selection_id
        and r.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

create or replace function public.list_placement_interview_appointment_identifiers(
  p_session_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_session public.placement_interview_sessions%rowtype;
begin
  -- Authorize via existing Placement operator contract (Head / Coordinator / GSA path).
  v_inst := public.placement_interview_require_operator();

  if p_session_id is null then
    raise exception 'PLACEMENT_INTERVIEW_VALIDATION';
  end if;

  select s.*
    into v_session
  from public.placement_interview_sessions s
  where s.id = p_session_id
    and s.institution_id = v_inst
  for share;

  if not found then
    raise exception 'PLACEMENT_INTERVIEW_NOT_FOUND';
  end if;

  -- Identifiers only for appointments that exist under this institution session
  -- AND resolve through the legitimate P7 candidate consistency relationship.
  -- No arbitrary student_id lookup is accepted.
  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.scheduled_start_at, x.appointment_id)
    from (
      select
        a.id as appointment_id,
        a.candidate_id,
        a.student_id,
        a.scheduled_start_at,
        coalesce(sp.register_number, '') as register_number,
        coalesce(sp.full_name, q.full_name, '') as full_name
      from public.placement_interview_appointments a
      join public.placement_interview_sessions s
        on s.id = a.session_id
       and s.institution_id = a.institution_id
      join public.placement_selection_candidates c
        on c.id = a.candidate_id
       and c.stage_id = a.stage_id
       and c.student_id = a.student_id
       and c.institution_id = a.institution_id
      join public.placement_student_identities i
        on i.id = c.student_id
       and i.institution_id = c.institution_id
      left join public.student_profiles sp
        on sp.id = i.student_profile_id
      left join lateral (
        select qq.full_name
        from public.placement_student_qualifications qq
        where qq.placement_identity_id = i.id
          and qq.institution_id = i.institution_id
        order by qq.updated_at desc
        limit 1
      ) q on true
      where a.session_id = v_session.id
        and a.institution_id = v_inst
        and s.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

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
    v_student := public.placement_current_student_identity_id();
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
  v_student := public.placement_current_student_identity_id();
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
  v_student := public.placement_current_student_identity_id();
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
  v_student := public.placement_current_student_identity_id();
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
  v_student := public.placement_current_student_identity_id();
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

create or replace function public.list_own_placement_final_selection()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student uuid;
  v_inst uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_FINAL_SELECTION_UNAUTHENTICATED';
  end if;
  if not public.is_student() then
    raise exception 'PLACEMENT_FINAL_SELECTION_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  v_student := public.placement_current_student_identity_id();
  if v_student is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.published_at desc nulls last)
    from (
      select
        r.id,
        r.drive_id,
        r.status,
        coalesce(r.selected_role, d.job_role) as role,
        coalesce(r.selected_location, d.job_location) as location,
        r.selection_date,
        fs.status as final_selection_status,
        fs.published_at,
        d.company_id,
        c.company_name as company_name,
        d.title as drive_title,
        d.job_role as drive_job_role,
        d.job_location as drive_job_location
      from public.placement_final_selection_results r
      join public.placement_final_selections fs
        on fs.id = r.final_selection_id
       and fs.institution_id = r.institution_id
      join public.placement_drives d
        on d.id = r.drive_id
       and d.institution_id = r.institution_id
      join public.placement_companies c
        on c.id = d.company_id
       and c.institution_id = d.institution_id
      where r.student_id = v_student
        and r.institution_id = v_inst
        and fs.status in ('PUBLISHED', 'CLOSED')
    ) x
  ), '[]'::jsonb);
end;
$$;

create or replace function public.list_own_placement_interview_schedule()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student uuid;
  v_inst uuid;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_INTERVIEW_UNAUTHENTICATED';
  end if;
  if not public.is_student() then
    raise exception 'PLACEMENT_INTERVIEW_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  v_student := public.placement_current_student_identity_id();
  if v_student is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(x))
    from (
      select
        a.id,
        a.drive_id,
        a.stage_id,
        a.session_id,
        a.scheduled_start_at,
        a.scheduled_end_at,
        a.status,
        s.mode,
        s.venue,
        s.meeting_url,
        s.joining_instructions,
        s.title as session_title,
        st.display_name as stage_display_name,
        st.stage_type
      from public.placement_interview_appointments a
      join public.placement_interview_sessions s
        on s.id = a.session_id
       and s.institution_id = a.institution_id
      join public.placement_selection_stages st
        on st.id = a.stage_id
       and st.institution_id = a.institution_id
      where a.student_id = v_student
        and a.institution_id = v_inst
        and a.status in ('SCHEDULED', 'COMPLETED', 'NO_SHOW', 'CANCELLED')
        and s.status in ('SCHEDULED', 'CANCELLED')
      order by a.scheduled_start_at
    ) x
  ), '[]'::jsonb);
end;
$$;

create or replace function public.list_own_placement_opportunities()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_student uuid;
begin
  if auth.uid() is null
    or not public.is_student()
    or not public.current_app_user_is_active() then
    return '[]'::jsonb;
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return '[]'::jsonb;
  end if;

  v_student := public.placement_current_student_identity_id();
  if v_student is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'drive_id', d.id,
      'drive_code', d.drive_code,
      'title', d.title,
      'company_name', c.company_name,
      'job_role', d.job_role,
      'job_location', d.job_location,
      'work_mode', d.work_mode,
      'drive_start_at', d.drive_start_at,
      'registration_opens_at', d.registration_opens_at,
      'registration_deadline', d.registration_deadline,
      'status', d.status,
      'existing_response', r.status,
      'rule_version', g.rule_version,
      'is_eligible', exists (
        select 1
        from public.placement_eligibility_snapshots s
        where s.drive_id = d.id
          and s.institution_id = v_inst
          and s.student_id = v_student
          and g.rule_version is not null
          and s.rule_version = g.rule_version
          and s.eligible = true
      )
    ) order by d.registration_deadline asc nulls last)
    from public.placement_drives d
    join public.placement_companies c
      on c.id = d.company_id
     and c.institution_id = d.institution_id
    left join lateral (
      select generations.rule_version
      from public.placement_eligibility_generations generations
      where generations.drive_id = d.id
        and generations.institution_id = d.institution_id
      order by generations.rule_version desc
      limit 1
    ) g on true
    left join public.placement_registrations r
      on r.drive_id = d.id
     and r.institution_id = d.institution_id
     and r.student_id = v_student
    where d.institution_id = v_inst
      and d.status = 'OPEN'
      and d.registration_opens_at is not null
      and d.registration_deadline is not null
      and now() >= d.registration_opens_at
      and now() <= d.registration_deadline
      and (
        d.application_audience = 'OPEN'
        or (
          g.rule_version is not null
          and (
            exists (
              select 1
              from public.placement_eligibility_snapshots s
              where s.drive_id = d.id
                and s.institution_id = v_inst
                and s.student_id = v_student
                and s.rule_version = g.rule_version
                and s.eligible = true
            )
            or exists (
              select 1
              from public.placement_candidate_inclusions i
              where i.drive_id = d.id
                and i.institution_id = v_inst
                and i.student_id = v_student
            )
          )
        )
      )
  ), '[]'::jsonb);
end;
$$;

create or replace function public.list_own_placement_drive_cards()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_student uuid;
begin
  if auth.uid() is null or not public.is_student() or not public.current_app_user_is_active() then
    return '[]'::jsonb;
  end if;
  v_inst := public.current_app_user_institution_id();
  v_student := public.placement_current_student_identity_id();
  if v_student is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'drive_id', d.id,
      'company_name', c.company_name,
      'title', d.title,
      'job_role', d.job_role,
      'job_location', d.job_location,
      'work_mode', d.work_mode,
      'job_description', d.job_description,
      'drive_start_at', d.drive_start_at,
      'status', d.status,
      'registration_status', r.status
    ) order by d.drive_start_at desc nulls last)
    from public.placement_registrations r
    join public.placement_drives d
      on d.id = r.drive_id
     and d.institution_id = r.institution_id
    join public.placement_companies c
      on c.id = d.company_id
     and c.institution_id = d.institution_id
    where r.student_id = v_student
      and r.institution_id = v_inst
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.expire_placement_offer_if_due(uuid) from public, anon;
grant execute on function public.expire_placement_offer_if_due(uuid) to authenticated;
revoke all on function public.accept_own_placement_offer(uuid) from public, anon;
grant execute on function public.accept_own_placement_offer(uuid) to authenticated;
revoke all on function public.decline_own_placement_offer(uuid, text, text) from public, anon;
grant execute on function public.decline_own_placement_offer(uuid, text, text) to authenticated;
revoke all on function public.list_own_placement_offers() from public, anon;
grant execute on function public.list_own_placement_offers() to authenticated;
revoke all on function public.list_placement_offers_for_drive(uuid) from public, anon;
grant execute on function public.list_placement_offers_for_drive(uuid) to authenticated;
revoke all on function public.list_placement_offer_identifiers(uuid) from public, anon;
grant execute on function public.list_placement_offer_identifiers(uuid) to authenticated;
revoke all on function public.list_placement_joinings_for_drive(uuid) from public, anon;
grant execute on function public.list_placement_joinings_for_drive(uuid) to authenticated;
revoke all on function public.list_own_placement_joinings() from public, anon;
grant execute on function public.list_own_placement_joinings() to authenticated;
revoke all on function public.list_placement_final_selection_pool(uuid) from public, anon;
grant execute on function public.list_placement_final_selection_pool(uuid) to authenticated;
revoke all on function public.list_placement_final_selection_result_identifiers(uuid) from public, anon;
grant execute on function public.list_placement_final_selection_result_identifiers(uuid) to authenticated;
revoke all on function public.list_own_placement_final_selection() from public, anon;
grant execute on function public.list_own_placement_final_selection() to authenticated;
revoke all on function public.list_placement_interview_appointment_identifiers(uuid) from public, anon;
grant execute on function public.list_placement_interview_appointment_identifiers(uuid) to authenticated;
revoke all on function public.list_own_placement_interview_schedule() from public, anon;
grant execute on function public.list_own_placement_interview_schedule() to authenticated;
revoke all on function public.list_own_placement_opportunities() from public, anon;
grant execute on function public.list_own_placement_opportunities() to authenticated;
revoke all on function public.list_own_placement_drive_cards() from public, anon;
grant execute on function public.list_own_placement_drive_cards() to authenticated;

-- Assessment results accept a journey identity id or a later-attached profile id.
-- Lookup does not create an identity and does not rewrite existing journey rows.
create or replace function public.upsert_placement_assessment_result(
  p_assessment_id uuid,
  p_student_id uuid,
  p_score numeric default null,
  p_outcome text default null,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_identity uuid;
  v_assessment public.placement_assessments%rowtype;
  v_participant public.placement_assessment_participants%rowtype;
  v_before public.placement_assessment_results%rowtype;
  v_row public.placement_assessment_results%rowtype;
  v_outcome text;
  v_score numeric;
begin
  if auth.uid() is null then
    raise exception 'PLACEMENT_ASSESSMENT_UNAUTHENTICATED';
  end if;
  if not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_ASSESSMENT_INACTIVE';
  end if;
  if not public.is_placement_operator() then
    raise exception 'PLACEMENT_ASSESSMENT_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null or p_assessment_id is null or p_student_id is null then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  v_identity := public.lookup_placement_journey_identity(v_inst, p_student_id);
  if v_identity is null then
    raise exception 'PLACEMENT_ASSESSMENT_PARTICIPANT_NOT_FOUND';
  end if;

  select * into v_assessment
  from public.placement_assessments a
  where a.id = p_assessment_id
    and a.institution_id = v_inst
  for update;
  if not found then
    raise exception 'PLACEMENT_ASSESSMENT_NOT_FOUND';
  end if;
  if v_assessment.status not in ('COMPLETED', 'RESULTS_DRAFT') then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;
  if v_assessment.status = 'RESULTS_PUBLISHED' then
    raise exception 'PLACEMENT_ASSESSMENT_FORBIDDEN';
  end if;

  select * into v_participant
  from public.placement_assessment_participants p
  where p.assessment_id = p_assessment_id
    and p.student_id = v_identity
    and p.institution_id = v_inst;
  if not found then
    raise exception 'PLACEMENT_ASSESSMENT_PARTICIPANT_NOT_FOUND';
  end if;

  v_score := p_score;
  v_outcome := nullif(btrim(coalesce(p_outcome, '')), '');

  if v_outcome = 'ABSENT' then
    v_score := null;
  elsif v_assessment.scoring_mode = 'NUMERIC' then
    if v_outcome is distinct from 'ABSENT' then
      if v_score is null then
        raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
      end if;
      if v_score < 0 or (v_assessment.max_marks is not null and v_score > v_assessment.max_marks) then
        raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
      end if;
      if v_assessment.qualifying_marks is not null then
        if v_score >= v_assessment.qualifying_marks then
          v_outcome := 'QUALIFIED';
        else
          v_outcome := 'NOT_QUALIFIED';
        end if;
      elsif v_outcome is null then
        v_outcome := 'RESULT_PENDING';
      end if;
    end if;
  else
    if v_outcome is null or v_outcome not in ('QUALIFIED', 'NOT_QUALIFIED', 'ABSENT', 'RESULT_PENDING') then
      raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
    end if;
    v_score := null;
  end if;

  if v_outcome is null or v_outcome not in ('QUALIFIED', 'NOT_QUALIFIED', 'ABSENT', 'RESULT_PENDING') then
    raise exception 'PLACEMENT_ASSESSMENT_VALIDATION';
  end if;

  select * into v_before
  from public.placement_assessment_results r
  where r.assessment_id = p_assessment_id
    and r.student_id = v_identity
    and r.institution_id = v_inst
  for update;

  if found then
    if v_before.outcome is distinct from 'RESULT_PENDING'
       and (v_before.score is distinct from v_score or v_before.outcome is distinct from v_outcome)
       and nullif(btrim(coalesce(p_reason, '')), '') is null
    then
      raise exception 'PLACEMENT_ASSESSMENT_CORRECTION_REASON_REQUIRED';
    end if;

    update public.placement_assessment_results
    set
      score = v_score,
      outcome = v_outcome,
      updated_by = auth.uid(),
      correction_reason = case
        when v_before.outcome is distinct from 'RESULT_PENDING'
          and (v_before.score is distinct from v_score or v_before.outcome is distinct from v_outcome)
        then nullif(btrim(coalesce(p_reason, '')), '')
        else v_before.correction_reason
      end
    where id = v_before.id
      and institution_id = v_inst
    returning * into v_row;
  else
    insert into public.placement_assessment_results (
      institution_id, assessment_id, participant_id, student_id,
      score, outcome, entered_by, updated_by, correction_reason
    ) values (
      v_inst,
      p_assessment_id,
      v_participant.id,
      v_identity,
      v_score,
      v_outcome,
      auth.uid(),
      auth.uid(),
      null
    )
    returning * into v_row;
  end if;

  perform public.placement_assessment_write_required_audit(
    'PLACEMENT_ASSESSMENT_RESULT_UPSERTED',
    v_row.id,
    case when v_before.id is null then null else to_jsonb(v_before) end,
    to_jsonb(v_row),
    p_reason
  );

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.upsert_placement_assessment_result(uuid, uuid, numeric, text, text)
  from public, anon;
grant execute on function public.upsert_placement_assessment_result(uuid, uuid, numeric, text, text)
  to authenticated;

comment on function public.upsert_placement_assessment_result(uuid, uuid, numeric, text, text) is
  'SECURITY DEFINER. Resolves the supplied student reference to placement_student_identities.id before reading or writing the assessment result. Does not create an identity and does not change historical journey ids.';

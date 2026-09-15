-- ISSM College OS
-- Placement Phase 3: Student Eligibility Management
-- Additive only. Does not modify Phase 1 or Phase 2 migrations.
-- Does not create student registration, invitations, notifications, or Placement staff roles.
-- Does not create a second student master. student_id references public.student_profiles(id).

create unique index if not exists placement_drives_id_institution_uidx
  on public.placement_drives (id, institution_id);

create table public.placement_eligibility_rules (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  rule_version integer not null,
  programme_ids uuid[] not null default '{}'::uuid[],
  batch_ids uuid[] not null default '{}'::uuid[],
  semester_ids uuid[] not null default '{}'::uuid[],
  section_ids uuid[] not null default '{}'::uuid[],
  specialization_ids uuid[] not null default '{}'::uuid[],
  created_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  constraint placement_eligibility_rules_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_eligibility_rules_version_positive check (rule_version > 0)
);

create unique index placement_eligibility_rules_drive_version_uidx
  on public.placement_eligibility_rules (drive_id, rule_version);
create index placement_eligibility_rules_institution_drive_idx
  on public.placement_eligibility_rules (institution_id, drive_id, rule_version desc);

comment on table public.placement_eligibility_rules is
  'Immutable Placement eligibility rule versions. Empty UUID arrays mean unrestricted. Same-dimension values are OR; dimensions combine with AND.';

create table public.placement_eligibility_generations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  rule_id uuid not null references public.placement_eligibility_rules (id) on delete restrict,
  rule_version integer not null,
  evaluated_at timestamptz not null,
  total_evaluated integer not null,
  eligible_count integer not null,
  not_eligible_count integer not null,
  created_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  constraint placement_eligibility_generations_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_eligibility_generations_counts_check check (
    total_evaluated >= 0
    and eligible_count >= 0
    and not_eligible_count >= 0
    and total_evaluated = eligible_count + not_eligible_count
  )
);

create unique index placement_eligibility_generations_drive_version_uidx
  on public.placement_eligibility_generations (drive_id, rule_version);
create index placement_eligibility_generations_institution_drive_idx
  on public.placement_eligibility_generations (institution_id, drive_id, evaluated_at desc);

comment on table public.placement_eligibility_generations is
  'Insert-only header proving a completed eligibility snapshot for one drive rule version. Required before DRAFT to OPEN.';

create table public.placement_eligibility_snapshots (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  rule_version integer not null,
  eligible boolean not null,
  reason_codes text[] not null,
  criteria_snapshot jsonb not null,
  academic_snapshot jsonb not null,
  evaluated_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint placement_eligibility_snapshots_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_eligibility_snapshots_reason_codes_not_empty check (cardinality(reason_codes) > 0)
);

create unique index placement_eligibility_snapshots_drive_student_version_uidx
  on public.placement_eligibility_snapshots (drive_id, student_id, rule_version);
create index placement_eligibility_snapshots_institution_drive_idx
  on public.placement_eligibility_snapshots (institution_id, drive_id, rule_version);
create index placement_eligibility_snapshots_drive_eligible_idx
  on public.placement_eligibility_snapshots (drive_id, rule_version, eligible);
create index placement_eligibility_snapshots_student_idx
  on public.placement_eligibility_snapshots (student_id);

comment on table public.placement_eligibility_snapshots is
  'Immutable per-student eligibility result for a drive rule version. student_id is public.student_profiles.id. Historical rows are never overwritten.';
comment on column public.placement_eligibility_snapshots.student_id is
  'Canonical Student identity: public.student_profiles.id. Not a Placement student master.';

revoke all on table public.placement_eligibility_rules from public, anon, authenticated;
grant select on table public.placement_eligibility_rules to authenticated;

revoke all on table public.placement_eligibility_generations from public, anon, authenticated;
grant select on table public.placement_eligibility_generations to authenticated;

revoke all on table public.placement_eligibility_snapshots from public, anon, authenticated;
grant select on table public.placement_eligibility_snapshots to authenticated;

alter table public.placement_eligibility_rules enable row level security;
alter table public.placement_eligibility_rules force row level security;
alter table public.placement_eligibility_generations enable row level security;
alter table public.placement_eligibility_generations force row level security;
alter table public.placement_eligibility_snapshots enable row level security;
alter table public.placement_eligibility_snapshots force row level security;

create policy placement_eligibility_rules_select_super_admin
on public.placement_eligibility_rules
for select
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_eligibility_generations_select_super_admin
on public.placement_eligibility_generations
for select
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_eligibility_snapshots_select_super_admin
on public.placement_eligibility_snapshots
for select
to authenticated
using (
  public.is_super_admin()
  and institution_id = public.current_app_user_institution_id()
);

create or replace function public.placement_eligibility_write_required_audit(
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
    'PLACEMENT_ELIGIBILITY',
    p_entity_id,
    p_before,
    p_after,
    p_reason,
    '{}'::jsonb
  );
end;
$$;

revoke all on function public.placement_eligibility_write_required_audit(text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;

comment on function public.placement_eligibility_write_required_audit(text, uuid, jsonb, jsonb, text) is
  'SECURITY DEFINER. Internal Placement eligibility audit insert. Failure rolls back the caller transaction. EXECUTE revoked from authenticated.';

create or replace function public.create_placement_eligibility_rule_version(
  p_drive_id uuid,
  p_programme_ids uuid[] default '{}'::uuid[],
  p_batch_ids uuid[] default '{}'::uuid[],
  p_semester_ids uuid[] default '{}'::uuid[],
  p_section_ids uuid[] default '{}'::uuid[],
  p_specialization_ids uuid[] default '{}'::uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_drive public.placement_drives%rowtype;
  v_rule public.placement_eligibility_rules%rowtype;
  v_programme_ids uuid[];
  v_batch_ids uuid[];
  v_semester_ids uuid[];
  v_section_ids uuid[];
  v_specialization_ids uuid[];
  v_next integer;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_ELIGIBILITY_FORBIDDEN';
  end if;
  if not public.is_super_admin() then
    raise exception 'PLACEMENT_ELIGIBILITY_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_ELIGIBILITY_FORBIDDEN';
  end if;
  if p_drive_id is null then
    raise exception 'PLACEMENT_ELIGIBILITY_VALIDATION';
  end if;

  select * into v_drive
  from public.placement_drives
  where id = p_drive_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'PLACEMENT_ELIGIBILITY_NOT_FOUND';
  end if;
  if v_drive.status <> 'DRAFT' then
    raise exception 'PLACEMENT_ELIGIBILITY_VALIDATION';
  end if;

  v_programme_ids := coalesce((
    select array_agg(distinct x order by x)
    from unnest(coalesce(p_programme_ids, '{}'::uuid[])) as x
    where x is not null
  ), '{}'::uuid[]);
  v_batch_ids := coalesce((
    select array_agg(distinct x order by x)
    from unnest(coalesce(p_batch_ids, '{}'::uuid[])) as x
    where x is not null
  ), '{}'::uuid[]);
  v_semester_ids := coalesce((
    select array_agg(distinct x order by x)
    from unnest(coalesce(p_semester_ids, '{}'::uuid[])) as x
    where x is not null
  ), '{}'::uuid[]);
  v_section_ids := coalesce((
    select array_agg(distinct x order by x)
    from unnest(coalesce(p_section_ids, '{}'::uuid[])) as x
    where x is not null
  ), '{}'::uuid[]);
  v_specialization_ids := coalesce((
    select array_agg(distinct x order by x)
    from unnest(coalesce(p_specialization_ids, '{}'::uuid[])) as x
    where x is not null
  ), '{}'::uuid[]);

  if exists (
    select 1 from unnest(v_programme_ids) as pid
    where not exists (
      select 1 from public.programmes p where p.id = pid and p.institution_id = v_inst
    )
  ) or exists (
    select 1 from unnest(v_batch_ids) as bid
    where not exists (
      select 1 from public.batches b where b.id = bid and b.institution_id = v_inst
    )
  ) or exists (
    select 1 from unnest(v_semester_ids) as sid
    where not exists (
      select 1 from public.semesters s where s.id = sid and s.institution_id = v_inst
    )
  ) or exists (
    select 1 from unnest(v_section_ids) as secid
    where not exists (
      select 1 from public.sections sec where sec.id = secid and sec.institution_id = v_inst
    )
  ) or exists (
    select 1 from unnest(v_specialization_ids) as spid
    where not exists (
      select 1 from public.specializations sp where sp.id = spid and sp.institution_id = v_inst
    )
  ) then
    raise exception 'PLACEMENT_ELIGIBILITY_VALIDATION';
  end if;

  select * into v_rule
  from public.placement_eligibility_rules
  where drive_id = v_drive.id
    and institution_id = v_inst
  order by rule_version desc
  limit 1;

  if found
     and v_rule.programme_ids is not distinct from v_programme_ids
     and v_rule.batch_ids is not distinct from v_batch_ids
     and v_rule.semester_ids is not distinct from v_semester_ids
     and v_rule.section_ids is not distinct from v_section_ids
     and v_rule.specialization_ids is not distinct from v_specialization_ids
  then
    return jsonb_build_object(
      'id', v_rule.id,
      'institution_id', v_rule.institution_id,
      'drive_id', v_rule.drive_id,
      'rule_version', v_rule.rule_version,
      'programme_ids', to_jsonb(v_rule.programme_ids),
      'batch_ids', to_jsonb(v_rule.batch_ids),
      'semester_ids', to_jsonb(v_rule.semester_ids),
      'section_ids', to_jsonb(v_rule.section_ids),
      'specialization_ids', to_jsonb(v_rule.specialization_ids),
      'created_at', v_rule.created_at,
      'created_by', v_rule.created_by
    );
  end if;

  v_next := coalesce(v_rule.rule_version, 0) + 1;

  insert into public.placement_eligibility_rules (
    institution_id,
    drive_id,
    rule_version,
    programme_ids,
    batch_ids,
    semester_ids,
    section_ids,
    specialization_ids,
    created_by
  ) values (
    v_inst,
    v_drive.id,
    v_next,
    v_programme_ids,
    v_batch_ids,
    v_semester_ids,
    v_section_ids,
    v_specialization_ids,
    auth.uid()
  )
  returning * into v_rule;

  perform public.placement_eligibility_write_required_audit(
    'PLACEMENT_ELIGIBILITY_RULE_CREATED',
    v_rule.id,
    null,
    jsonb_build_object(
      'drive_id', v_rule.drive_id,
      'rule_version', v_rule.rule_version,
      'programme_ids', to_jsonb(v_rule.programme_ids),
      'batch_ids', to_jsonb(v_rule.batch_ids),
      'semester_ids', to_jsonb(v_rule.semester_ids),
      'section_ids', to_jsonb(v_rule.section_ids),
      'specialization_ids', to_jsonb(v_rule.specialization_ids)
    ),
    null
  );

  return jsonb_build_object(
    'id', v_rule.id,
    'institution_id', v_rule.institution_id,
    'drive_id', v_rule.drive_id,
    'rule_version', v_rule.rule_version,
    'programme_ids', to_jsonb(v_rule.programme_ids),
    'batch_ids', to_jsonb(v_rule.batch_ids),
    'semester_ids', to_jsonb(v_rule.semester_ids),
    'section_ids', to_jsonb(v_rule.section_ids),
    'specialization_ids', to_jsonb(v_rule.specialization_ids),
    'created_at', v_rule.created_at,
    'created_by', v_rule.created_by
  );
end;
$$;

revoke all on function public.create_placement_eligibility_rule_version(uuid, uuid[], uuid[], uuid[], uuid[], uuid[])
  from public, anon;
grant execute on function public.create_placement_eligibility_rule_version(uuid, uuid[], uuid[], uuid[], uuid[], uuid[])
  to authenticated;

comment on function public.create_placement_eligibility_rule_version(uuid, uuid[], uuid[], uuid[], uuid[], uuid[]) is
  'SECURITY DEFINER. Super Admin only. Locks the DRAFT drive, inserts the next immutable eligibility rule version when criteria change, and writes required audit in the same transaction. Actor and institution come from auth.uid(). Identical criteria return the current version without a new row or audit.';

create or replace function public.generate_placement_eligibility_snapshot(p_drive_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_drive public.placement_drives%rowtype;
  v_rule public.placement_eligibility_rules%rowtype;
  v_evaluated_at timestamptz;
  v_criteria jsonb;
  v_total integer;
  v_eligible integer;
  v_not_eligible integer;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    raise exception 'PLACEMENT_ELIGIBILITY_FORBIDDEN';
  end if;
  if not public.is_super_admin() then
    raise exception 'PLACEMENT_ELIGIBILITY_FORBIDDEN';
  end if;

  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_ELIGIBILITY_FORBIDDEN';
  end if;
  if p_drive_id is null then
    raise exception 'PLACEMENT_ELIGIBILITY_VALIDATION';
  end if;

  select * into v_drive
  from public.placement_drives
  where id = p_drive_id
    and institution_id = v_inst
  for update;

  if not found then
    raise exception 'PLACEMENT_ELIGIBILITY_NOT_FOUND';
  end if;
  if v_drive.status <> 'DRAFT' then
    raise exception 'PLACEMENT_ELIGIBILITY_VALIDATION';
  end if;

  select * into v_rule
  from public.placement_eligibility_rules
  where id = (
    select r.id
    from public.placement_eligibility_rules r
    where r.drive_id = v_drive.id
      and r.institution_id = v_inst
    order by r.rule_version desc
    limit 1
  )
  for update;

  if not found then
    raise exception 'PLACEMENT_ELIGIBILITY_VALIDATION';
  end if;

  if exists (
    select 1
    from public.placement_eligibility_generations g
    where g.drive_id = v_drive.id
      and g.rule_version = v_rule.rule_version
      and g.institution_id = v_inst
  ) then
    raise exception 'PLACEMENT_ELIGIBILITY_CONFLICT';
  end if;

  if exists (
    select 1
    from unnest(v_rule.programme_ids) as pid
    where not exists (
      select 1 from public.programmes p
      where p.id = pid and p.institution_id = v_inst
    )
  ) or exists (
    select 1
    from unnest(v_rule.batch_ids) as bid
    where not exists (
      select 1 from public.batches b
      where b.id = bid and b.institution_id = v_inst
    )
  ) or exists (
    select 1
    from unnest(v_rule.semester_ids) as sid
    where not exists (
      select 1 from public.semesters s
      where s.id = sid and s.institution_id = v_inst
    )
  ) or exists (
    select 1
    from unnest(v_rule.section_ids) as secid
    where not exists (
      select 1 from public.sections sec
      where sec.id = secid and sec.institution_id = v_inst
    )
  ) or exists (
    select 1
    from unnest(v_rule.specialization_ids) as spid
    where not exists (
      select 1 from public.specializations sp
      where sp.id = spid and sp.institution_id = v_inst
    )
  ) then
    raise exception 'PLACEMENT_ELIGIBILITY_VALIDATION';
  end if;

  v_evaluated_at := now();
  v_criteria := jsonb_build_object(
    'programmes', to_jsonb(v_rule.programme_ids),
    'batches', to_jsonb(v_rule.batch_ids),
    'semesters', to_jsonb(v_rule.semester_ids),
    'sections', to_jsonb(v_rule.section_ids),
    'specializations', to_jsonb(v_rule.specialization_ids)
  );

  insert into public.placement_eligibility_snapshots (
    institution_id,
    drive_id,
    student_id,
    rule_version,
    eligible,
    reason_codes,
    criteria_snapshot,
    academic_snapshot,
    evaluated_at
  )
  select
    v_inst,
    v_drive.id,
    s.id,
    v_rule.rule_version,
    (coalesce(cardinality(reason.codes), 0) = 0),
    case
      when coalesce(cardinality(reason.codes), 0) = 0 then array['ELIGIBLE']::text[]
      else reason.codes
    end,
    v_criteria,
    jsonb_build_object(
      'programme_id', e.programme_id,
      'batch_id', e.batch_id,
      'semester_id', e.semester_id,
      'section_id', e.section_id,
      'specialization_id', e.specialization_id,
      'student_status', s.status,
      'enrolment_status', case
        when coalesce(c.active_count, 0) = 1 then e.status
        else null
      end
    ),
    v_evaluated_at
  from public.student_profiles s
  left join (
    select e0.student_profile_id, count(*)::integer as active_count
    from public.student_academic_enrolments e0
    where e0.institution_id = v_inst
      and e0.status = 'ACTIVE'
    group by e0.student_profile_id
  ) c on c.student_profile_id = s.id
  left join public.student_academic_enrolments e
    on e.student_profile_id = s.id
   and e.institution_id = v_inst
   and e.status = 'ACTIVE'
   and coalesce(c.active_count, 0) = 1
  cross join lateral (
    select array_remove(array[
      case when s.status is distinct from 'ACTIVE' then 'STUDENT_NOT_ACTIVE' end,
      case when coalesce(c.active_count, 0) = 0 then 'NO_ACTIVE_ENROLMENT' end,
      case when coalesce(c.active_count, 0) > 1 then 'MULTIPLE_ACTIVE_ENROLMENTS' end,
      case
        when coalesce(c.active_count, 0) = 1
         and cardinality(v_rule.programme_ids) > 0
         and not (e.programme_id = any (v_rule.programme_ids))
        then 'PROGRAMME_NOT_ELIGIBLE'
      end,
      case
        when coalesce(c.active_count, 0) = 1
         and cardinality(v_rule.batch_ids) > 0
         and not (e.batch_id = any (v_rule.batch_ids))
        then 'BATCH_NOT_ELIGIBLE'
      end,
      case
        when coalesce(c.active_count, 0) = 1
         and cardinality(v_rule.semester_ids) > 0
         and not (e.semester_id = any (v_rule.semester_ids))
        then 'SEMESTER_NOT_ELIGIBLE'
      end,
      case
        when coalesce(c.active_count, 0) = 1
         and cardinality(v_rule.section_ids) > 0
         and not (e.section_id = any (v_rule.section_ids))
        then 'SECTION_NOT_ELIGIBLE'
      end,
      case
        when coalesce(c.active_count, 0) = 1
         and cardinality(v_rule.specialization_ids) > 0
         and (
           e.specialization_id is null
           or not (e.specialization_id = any (v_rule.specialization_ids))
         )
        then 'SPECIALIZATION_NOT_ELIGIBLE'
      end
    ]::text[], null) as codes
  ) reason
  where s.institution_id = v_inst;

  select
    count(*)::integer,
    count(*) filter (where eligible)::integer,
    count(*) filter (where not eligible)::integer
    into v_total, v_eligible, v_not_eligible
  from public.placement_eligibility_snapshots
  where drive_id = v_drive.id
    and rule_version = v_rule.rule_version
    and institution_id = v_inst;

  insert into public.placement_eligibility_generations (
    institution_id,
    drive_id,
    rule_id,
    rule_version,
    evaluated_at,
    total_evaluated,
    eligible_count,
    not_eligible_count,
    created_by
  ) values (
    v_inst,
    v_drive.id,
    v_rule.id,
    v_rule.rule_version,
    v_evaluated_at,
    coalesce(v_total, 0),
    coalesce(v_eligible, 0),
    coalesce(v_not_eligible, 0),
    auth.uid()
  );

  perform public.placement_eligibility_write_required_audit(
    'PLACEMENT_ELIGIBILITY_SNAPSHOT_GENERATED',
    v_drive.id,
    null,
    jsonb_build_object(
      'drive_id', v_drive.id,
      'rule_version', v_rule.rule_version,
      'total_evaluated', coalesce(v_total, 0),
      'eligible_count', coalesce(v_eligible, 0),
      'not_eligible_count', coalesce(v_not_eligible, 0)
    ),
    null
  );

  return jsonb_build_object(
    'drive_id', v_drive.id,
    'rule_version', v_rule.rule_version,
    'evaluated_at', v_evaluated_at,
    'total_evaluated', coalesce(v_total, 0),
    'eligible_count', coalesce(v_eligible, 0),
    'not_eligible_count', coalesce(v_not_eligible, 0)
  );
end;
$$;

revoke all on function public.generate_placement_eligibility_snapshot(uuid) from public, anon;
grant execute on function public.generate_placement_eligibility_snapshot(uuid) to authenticated;

comment on function public.generate_placement_eligibility_snapshot(uuid) is
  'SECURITY DEFINER. Super Admin only. Set-based eligibility snapshot for the current DRAFT drive rule version. Institution and actor come from auth.uid(). Snapshot + generation + audit are one transaction. Authenticated clients cannot insert snapshot rows directly.';

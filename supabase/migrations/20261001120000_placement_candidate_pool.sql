create unique index if not exists student_profiles_id_institution_uidx
  on public.student_profiles (id, institution_id);

-- Placement candidate pool and staff participation.
-- Additive. Does not redefine P12 eligible counts.
-- Manual inclusion is not a registration. Staff participation writes the existing
-- placement_registrations row as REGISTERED and never overwrites NOT_INTERESTED.

create table public.placement_candidate_inclusions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  drive_id uuid not null references public.placement_drives (id) on delete restrict,
  student_id uuid not null references public.student_profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  constraint placement_candidate_inclusions_drive_institution_fkey
    foreign key (drive_id, institution_id)
    references public.placement_drives (id, institution_id)
    on delete restrict,
  constraint placement_candidate_inclusions_student_institution_fkey
    foreign key (student_id, institution_id)
    references public.student_profiles (id, institution_id)
    on delete restrict
);

create unique index placement_candidate_inclusions_drive_student_uidx
  on public.placement_candidate_inclusions (drive_id, student_id);

comment on table public.placement_candidate_inclusions is
  'Manual candidate-pool membership. Not participation. Does not insert placement_registrations.';

revoke all on table public.placement_candidate_inclusions from public, anon, authenticated;
grant select on table public.placement_candidate_inclusions to authenticated;

alter table public.placement_candidate_inclusions enable row level security;
alter table public.placement_candidate_inclusions force row level security;

create policy placement_candidate_inclusions_select_operator
on public.placement_candidate_inclusions
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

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
  v_student public.student_profiles%rowtype;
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

  select * into v_student
  from public.student_profiles
  where id = p_student_id
    and institution_id = v_inst
    and status = 'ACTIVE';
  if not found then
    raise exception 'PLACEMENT_CANDIDATE_NOT_FOUND';
  end if;

  if exists (
    select 1
    from public.placement_candidate_inclusions
    where drive_id = v_drive.id
      and student_id = v_student.id
  ) then
    raise exception 'PLACEMENT_CANDIDATE_DUPLICATE';
  end if;

  insert into public.placement_candidate_inclusions (
    institution_id, drive_id, student_id, created_by
  ) values (
    v_inst, v_drive.id, v_student.id, auth.uid()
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
  v_student public.student_profiles%rowtype;
  v_rule public.placement_eligibility_rules%rowtype;
  v_generation public.placement_eligibility_generations%rowtype;
  v_existing public.placement_registrations%rowtype;
  v_registration public.placement_registrations%rowtype;
  v_now timestamptz;
  v_in_pool boolean;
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
  v_now := now();
  if v_drive.registration_opens_at is null
     or v_drive.registration_deadline is null
     or v_now < v_drive.registration_opens_at
     or v_now > v_drive.registration_deadline then
    raise exception 'PLACEMENT_PARTICIPANT_WINDOW_CLOSED';
  end if;

  select * into v_student
  from public.student_profiles
  where id = p_student_id
    and institution_id = v_inst
    and status = 'ACTIVE';
  if not found then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_FOUND';
  end if;

  select * into v_rule
  from public.placement_eligibility_rules
  where drive_id = v_drive.id
    and institution_id = v_inst
  order by rule_version desc
  limit 1;
  if not found then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_CANDIDATE';
  end if;

  select * into v_generation
  from public.placement_eligibility_generations
  where drive_id = v_drive.id
    and institution_id = v_inst
    and rule_version = v_rule.rule_version;
  if not found then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_CANDIDATE';
  end if;

  v_in_pool := exists (
    select 1
    from public.placement_eligibility_snapshots s
    where s.drive_id = v_drive.id
      and s.student_id = v_student.id
      and s.rule_version = v_rule.rule_version
      and s.eligible = true
  ) or exists (
    select 1
    from public.placement_candidate_inclusions i
    where i.drive_id = v_drive.id
      and i.student_id = v_student.id
  );
  if not v_in_pool then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_CANDIDATE';
  end if;

  select * into v_existing
  from public.placement_registrations
  where drive_id = v_drive.id
    and student_id = v_student.id;
  if found and v_existing.status = 'NOT_INTERESTED' then
    raise exception 'PLACEMENT_PARTICIPANT_NOT_INTERESTED';
  end if;
  if found then
    raise exception 'PLACEMENT_PARTICIPANT_DUPLICATE';
  end if;

  insert into public.placement_registrations (
    institution_id, drive_id, student_id, eligibility_generation_id, status, responded_at
  ) values (
    v_inst, v_drive.id, v_student.id, v_generation.id, 'REGISTERED', v_now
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
      'source', 'placement_staff'
    ),
    null,
    jsonb_build_object('source', 'add_placement_drive_participant')
  );

  return jsonb_build_object(
    'id', v_registration.id,
    'drive_id', v_registration.drive_id,
    'student_id', v_registration.student_id,
    'status', v_registration.status
  );
end;
$$;

revoke all on function public.add_placement_drive_participant(uuid, uuid) from public, anon;
grant execute on function public.add_placement_drive_participant(uuid, uuid) to authenticated;

-- Student self-apply also accepts a manual candidate-pool inclusion.
-- Eligible snapshot remains the criteria path. P12 eligible counts are unchanged.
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
  v_existing public.placement_registrations%rowtype;
  v_registration public.placement_registrations%rowtype;
  v_action text;
  v_now timestamptz;
  v_allowed boolean;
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

  select * into v_student
  from public.student_profiles
  where user_id = auth.uid()
    and institution_id = v_inst;
  if not found or v_student.status is distinct from 'ACTIVE' then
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
      and s.student_id = v_student.id
      and s.rule_version = v_rule.rule_version
      and s.eligible = true
  ) or exists (
    select 1
    from public.placement_candidate_inclusions i
    where i.drive_id = v_drive.id
      and i.student_id = v_student.id
  );
  if not v_allowed then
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

  insert into public.placement_registrations (
    institution_id, drive_id, student_id, eligibility_generation_id, status, responded_at
  ) values (
    v_inst, v_drive.id, v_student.id, v_generation.id, p_response, v_now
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
  select sp.id into v_student
  from public.student_profiles sp
  where sp.user_id = auth.uid()
    and sp.institution_id = v_inst;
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

revoke all on function public.list_own_placement_drive_cards() from public, anon;
grant execute on function public.list_own_placement_drive_cards() to authenticated;

comment on function public.list_own_placement_drive_cards() is
  'SECURITY DEFINER. Own student registrations only. Returns company display name and student-facing drive fields. Omits contact details and internal notes.';

create or replace function public.search_placement_academic_students(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_q text;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_placement_operator() then
    return '[]'::jsonb;
  end if;

  v_inst := public.current_app_user_institution_id();
  v_q := replace(replace(replace(trim(coalesce(p_query, '')), '\', '\\'), '%', '\%'), '_', '\_');
  if length(v_q) < 2 then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'student_id', row_data.id,
      'register_number', row_data.register_number,
      'full_name', row_data.full_name
    ) order by row_data.full_name)
    from (
      select id, register_number, full_name
      from public.student_profiles
      where institution_id = v_inst
        and status = 'ACTIVE'
        and (
          register_number ilike '%' || v_q || '%' escape '\'
          or full_name ilike '%' || v_q || '%' escape '\'
        )
      order by full_name
      limit 20
    ) row_data
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.search_placement_academic_students(text) from public, anon;
grant execute on function public.search_placement_academic_students(text) to authenticated;

comment on function public.search_placement_academic_students(text) is
  'SECURITY DEFINER. Placement operators only. Active students in the caller institution. Name and register number only.';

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
    select 1
    from public.placement_drives d
    where d.id = p_drive_id
      and d.institution_id = v_inst
  ) then
    return '[]'::jsonb;
  end if;

  select g.rule_version into v_version
  from public.placement_eligibility_generations g
  where g.drive_id = p_drive_id
    and g.institution_id = v_inst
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
        sp.register_number,
        sp.full_name,
        pr.name as programme_name
      from public.placement_eligibility_snapshots s
      join public.student_profiles sp
        on sp.id = s.student_id
       and sp.institution_id = s.institution_id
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
        i.student_id,
        sp.register_number,
        sp.full_name,
        (
          select pr2.name
          from public.student_academic_enrolments e
          join public.programmes pr2
            on pr2.id = e.programme_id
           and pr2.institution_id = e.institution_id
          where e.student_profile_id = i.student_id
            and e.institution_id = i.institution_id
            and e.status = 'ACTIVE'
          order by e.updated_at desc nulls last
          limit 1
        ) as programme_name
      from public.placement_candidate_inclusions i
      join public.student_profiles sp
        on sp.id = i.student_id
       and sp.institution_id = i.institution_id
      where i.drive_id = p_drive_id
        and i.institution_id = v_inst
        and not exists (
          select 1
          from public.placement_eligibility_snapshots s2
          where s2.drive_id = i.drive_id
            and s2.institution_id = i.institution_id
            and s2.student_id = i.student_id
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

comment on function public.list_placement_candidate_pool(uuid) is
  'SECURITY DEFINER. Placement operators, same institution. Eligible snapshot students union manual inclusions, one row per student. Does not read or write registrations.';

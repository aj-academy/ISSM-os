-- Placement Student Data: House assignment + Mentor master foundation.
-- Additive only. Local review — do not apply to production without ops approval.
-- Does not modify Academics or Admissions.
-- Does not rewrite applied migrations.
-- Does not seed mentors without an explicit institution_id (see seed section).
--
-- Application follow-up (not in this migration):
--   - Extend PLACEMENT_STUDENT_FIELDS / normalizeQualification for optional house + mentor
--   - Persist house + mentor_id in qualificationRow / savePlacementStudentData / import confirm
--   - Map new list_placement_student_dataset keys in mapDatasetRow
--   - Manage Mentors UI + filters + bulk assign (extend Assign Campus pattern)
--   - Import: optional aliases; unmatched house/mentor names -> NEEDS_REVIEW (no auto-create)

-- ---------------------------------------------------------------------------
-- 1. Mentor master
-- ---------------------------------------------------------------------------
create table public.placement_mentors (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete restrict,
  mentor_name text not null,
  status text not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users (id) on delete restrict,
  updated_by uuid references public.users (id) on delete restrict,
  constraint placement_mentors_status_check
    check (status in ('ACTIVE', 'INACTIVE')),
  constraint placement_mentors_name_not_blank
    check (length(btrim(mentor_name)) > 0),
  constraint placement_mentors_id_institution_key
    unique (id, institution_id)
);

comment on table public.placement_mentors is
  'Placement Mentor Master. Institution-scoped. Soft-deactivate via status; no DELETE grant.';

comment on column public.placement_mentors.mentor_name is
  'Display name for Placement Student Data mentor assignment.';

comment on column public.placement_mentors.status is
  'ACTIVE mentors are assignable to new students. INACTIVE mentors remain visible on historical assignments.';

create unique index placement_mentors_institution_active_name_uidx
  on public.placement_mentors (institution_id, lower(btrim(mentor_name)))
  where status = 'ACTIVE';

create index placement_mentors_institution_status_idx
  on public.placement_mentors (institution_id, status);

create index placement_mentors_institution_updated_idx
  on public.placement_mentors (institution_id, updated_at desc);

create trigger placement_mentors_set_updated_at
before update on public.placement_mentors
for each row execute function public.set_updated_at();

revoke all on table public.placement_mentors from public, anon, authenticated;
grant select, insert, update on table public.placement_mentors to authenticated;

alter table public.placement_mentors enable row level security;
alter table public.placement_mentors force row level security;

create policy placement_mentors_select_operator
on public.placement_mentors
for select to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_mentors_insert_operator
on public.placement_mentors
for insert to authenticated
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

create policy placement_mentors_update_operator
on public.placement_mentors
for update to authenticated
using (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
)
with check (
  public.is_placement_operator()
  and institution_id = public.current_app_user_institution_id()
);

-- No DELETE grant and no DELETE policy — deactivation only.

-- ---------------------------------------------------------------------------
-- 2. House + mentor assignment on qualifications
-- ---------------------------------------------------------------------------
alter table public.placement_student_qualifications
  add column house text;

alter table public.placement_student_qualifications
  add column mentor_id uuid;

comment on column public.placement_student_qualifications.house is
  'Optional Placement house label. NULL means Not Assigned. Controlled CHECK list; not a separate master table.';

comment on column public.placement_student_qualifications.mentor_id is
  'Optional FK to placement_mentors. Same-institution enforced via composite FK. NULL means Not Assigned.';

alter table public.placement_student_qualifications
  add constraint placement_student_qualifications_house_check
  check (
    house is null
    or house in (
      'Phoenix',
      'Peregrine',
      'Pegasus',
      'Raptors',
      'Cerberus',
      'Loxodont',
      'Leviathans',
      'Cretanbull',
      'T-rex',
      'Centaurs'
    )
  );

-- Composite FK: mentor must belong to the same institution as the qualification row.
alter table public.placement_student_qualifications
  add constraint placement_student_qualifications_mentor_institution_fkey
  foreign key (mentor_id, institution_id)
  references public.placement_mentors (id, institution_id)
  on delete restrict;

create index placement_student_qualifications_institution_house_idx
  on public.placement_student_qualifications (institution_id, house);

create index placement_student_qualifications_institution_mentor_idx
  on public.placement_student_qualifications (institution_id, mentor_id);

-- ---------------------------------------------------------------------------
-- 3. Dataset RPC — jsonb return type; additive keys only
-- ---------------------------------------------------------------------------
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
        'house', q.house,
        'mentorId', m.id,
        'mentorName', m.mentor_name,
        'mentorStatus', m.status,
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
      left join public.placement_mentors m
        on m.id = q.mentor_id
       and m.institution_id = q.institution_id
      where q.institution_id = v_inst
    ) rows
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_placement_student_dataset() from public, anon;
grant execute on function public.list_placement_student_dataset() to authenticated;

comment on function public.list_placement_student_dataset() is
  'SECURITY DEFINER. Placement-operator Student Data list for the caller institution. Includes optional house and mentor fields.';

-- ---------------------------------------------------------------------------
-- 4. Initial mentors — NOT seeded (no safe institution_id in-repo)
-- ---------------------------------------------------------------------------
-- Reviewer must supply the ISSM institution UUID explicitly before apply, e.g.:
--
-- insert into public.placement_mentors (institution_id, mentor_name, status)
-- select v.institution_id, v.mentor_name, 'ACTIVE'
-- from (
--   values
--     ('<ISSM_INSTITUTION_UUID>'::uuid, 'Saravanan'),
--     ('<ISSM_INSTITUTION_UUID>'::uuid, 'Gayathri'),
--     ('<ISSM_INSTITUTION_UUID>'::uuid, 'Kaushik')
-- ) as v(institution_id, mentor_name)
-- where exists (
--   select 1 from public.institutions i where i.id = v.institution_id
-- )
-- and not exists (
--   select 1
--   from public.placement_mentors pm
--   where pm.institution_id = v.institution_id
--     and pm.status = 'ACTIVE'
--     and lower(btrim(pm.mentor_name)) = lower(btrim(v.mentor_name))
-- );

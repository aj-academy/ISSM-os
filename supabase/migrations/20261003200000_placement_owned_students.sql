-- Placement students who are not in Academics stay on the same qualification table.
-- student_id remains the academic link when one exists. It is empty only for a new Placement student.
-- No second student master and no academic writes.

alter table public.placement_student_qualifications
  add column if not exists full_name text;

alter table public.placement_student_qualifications
  alter column student_id drop not null;

alter table public.placement_student_qualifications
  drop constraint if exists placement_student_qualifications_owned_name_check;

alter table public.placement_student_qualifications
  add constraint placement_student_qualifications_owned_name_check
  check (student_id is not null or length(btrim(coalesce(full_name, ''))) > 0);

create unique index if not exists placement_student_qualifications_owned_identity_uidx
  on public.placement_student_qualifications (institution_id, lower(btrim(full_name)), campus)
  where student_id is null;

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
        'student_id', sp.id,
        'full_name', sp.full_name,
        'register_number', sp.register_number,
        'official_email', sp.official_email,
        'institution_short_name', i.short_name,
        'campus', q.campus,
        'record_kind', 'academic'
      ) as row_data
      from public.student_profiles sp
      join public.institutions i on i.id = sp.institution_id
      left join public.placement_student_qualifications q
        on q.student_id = sp.id
       and q.institution_id = sp.institution_id
      where sp.institution_id = v_inst
        and sp.status = 'ACTIVE'
      union all
      select jsonb_build_object(
        'student_id', q.id,
        'full_name', q.full_name,
        'register_number', '',
        'official_email', '',
        'institution_short_name', '',
        'campus', q.campus,
        'record_kind', 'placement'
      )
      from public.placement_student_qualifications q
      where q.institution_id = v_inst
        and q.student_id is null
    ) rows
  ), '[]'::jsonb);
end;
$$;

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
        'studentId', sp.id,
        'name', sp.full_name,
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
      join public.student_profiles sp
        on sp.id = q.student_id
       and sp.institution_id = q.institution_id
      where q.institution_id = v_inst
      union all
      select jsonb_build_object(
        'studentId', q.id,
        'name', q.full_name,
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
      )
      from public.placement_student_qualifications q
      where q.institution_id = v_inst
        and q.student_id is null
    ) rows
  ), '[]'::jsonb);
end;
$$;

-- Placement Student Data: expose canonical student_profiles contact fields
-- through the existing SECURITY DEFINER dataset RPC (additive jsonb keys only).
-- Does not store contacts on placement_student_* tables.
--
-- Apply manually after review. Do not run against Production without approval.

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
        'mbaSemester4', q.mba_semester_4,
        'officialEmail', sp.official_email,
        'mobile', sp.mobile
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
  'SECURITY DEFINER. Placement-operator Student Data list for the caller institution. Includes house, mentor, and canonical student_profiles contact fields (officialEmail, mobile).';

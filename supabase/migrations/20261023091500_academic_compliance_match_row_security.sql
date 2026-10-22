-- E4 follow-up: prevent RLS recursion when student SELECT policies call
-- academic_document_requirement_matches_student (FORCE RLS + SECURITY DEFINER).

create or replace function public.academic_document_requirement_matches_student(
  p_requirement_id uuid,
  p_student_profile_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
set row_security = off
as $$
begin
  return exists (
    select 1
    from public.academic_document_requirements r
    join public.student_academic_enrolments e
      on e.student_profile_id = p_student_profile_id
     and e.institution_id = r.institution_id
     and e.status = 'ACTIVE'
    join public.sections sec
      on sec.id = e.section_id
    left join public.batches b
      on b.id = e.batch_id
    where r.id = p_requirement_id
      and r.status = 'ACTIVE'
      and (r.campus_id is null or r.campus_id = sec.campus_id)
      and (r.programme_id is null or r.programme_id = e.programme_id)
      and (r.academic_year_id is null or r.academic_year_id = b.academic_year_id)
      and (r.batch_id is null or r.batch_id = e.batch_id)
      and (r.semester_id is null or r.semester_id = e.semester_id)
      and (r.section_id is null or r.section_id = e.section_id)
  );
end;
$$;

revoke all on function public.academic_document_requirement_matches_student(uuid, uuid)
  from public, anon;
grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;

-- Same hardening for coordinator review helper (reads enrolments/sections under FORCE RLS).
create or replace function public.academic_compliance_coordinator_can_review_student(
  p_student_profile_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
set row_security = off
as $$
begin
  return
    public.is_faculty_coordinator()
    and exists (
      select 1
      from public.student_academic_enrolments e
      where e.student_profile_id = p_student_profile_id
        and e.institution_id = public.current_app_user_institution_id()
        and e.status = 'ACTIVE'
        and public.coordinator_has_scope(
          e.programme_id,
          e.batch_id,
          e.semester_id,
          e.section_id
        )
        and public.academic_enrolment_section_campus_visible(e.section_id)
    );
end;
$$;

revoke all on function public.academic_compliance_coordinator_can_review_student(uuid)
  from public, anon;
grant execute on function public.academic_compliance_coordinator_can_review_student(uuid)
  to authenticated;

grant execute on function public.academic_document_requirement_matches_student(uuid, uuid)
  to authenticated;
grant execute on function public.academic_compliance_can_review_student(uuid)
  to authenticated;

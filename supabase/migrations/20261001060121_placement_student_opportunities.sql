-- Recovered from deployed DEV catalog after original migration source was lost.
-- Function definition, ACL, configuration, and comments verified against DEV.
--
-- ISSM College OS
-- Placement: list_own_placement_opportunities
-- Additive SECURITY DEFINER read RPC. Does not create tables. Does not write
-- eligibility or registrations.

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

  select sp.id into v_student
  from public.student_profiles sp
  where sp.user_id = auth.uid()
    and sp.institution_id = v_inst
    and sp.status = 'ACTIVE';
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
      'rule_version', g.rule_version
    ) order by d.registration_deadline asc nulls last)
    from public.placement_drives d
    join public.placement_companies c
      on c.id = d.company_id
     and c.institution_id = d.institution_id
    join lateral (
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
  ), '[]'::jsonb);
end;
$$;

comment on function public.list_own_placement_opportunities() is
  'SECURITY DEFINER. Own active student, same institution. Open drives inside the registration window where the caller is on the current eligible snapshot or has their own candidate inclusion. Returns company display name and student-facing drive fields. Omits contact details and internal notes. Does not write eligibility or registrations.';

revoke all on function public.list_own_placement_opportunities()
  from public, anon;
grant execute on function public.list_own_placement_opportunities()
  to authenticated;

-- Recovered from deployed DEV catalog after original migration source was lost.
-- Function definition, ACL, configuration, and comments verified against DEV.
--
-- ISSM College OS
-- Placement: list_placement_candidate_pool
-- Additive SECURITY DEFINER read RPC. Does not create tables. Does not write
-- eligibility, registrations, or inclusions.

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

comment on function public.list_placement_candidate_pool(uuid) is
  'SECURITY DEFINER. Placement operators, same institution. Eligible snapshot students union manual inclusions, one row per student. Does not read or write registrations.';

revoke all on function public.list_placement_candidate_pool(uuid)
  from public, anon;
grant execute on function public.list_placement_candidate_pool(uuid)
  to authenticated;

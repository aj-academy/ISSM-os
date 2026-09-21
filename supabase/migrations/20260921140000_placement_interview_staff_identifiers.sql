-- Phase 8 hotfix: narrow staff-safe human identifiers for interview appointments.
-- Does NOT broaden student_profiles RLS.
-- Does NOT modify 20260921120000_placement_interview_management.sql.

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
        sp.register_number,
        sp.full_name
      from public.placement_interview_appointments a
      join public.placement_interview_sessions s
        on s.id = a.session_id
       and s.institution_id = a.institution_id
      join public.placement_selection_candidates c
        on c.id = a.candidate_id
       and c.stage_id = a.stage_id
       and c.student_id = a.student_id
       and c.institution_id = a.institution_id
      join public.student_profiles sp
        on sp.id = c.student_id
       and sp.institution_id = a.institution_id
      where a.session_id = v_session.id
        and a.institution_id = v_inst
        and s.institution_id = v_inst
    ) x
  ), '[]'::jsonb);
end;
$$;

comment on function public.list_placement_interview_appointment_identifiers(uuid) is
  'SECURITY DEFINER. Placement operators only. Returns register_number/full_name for appointments under a session via P7 candidate consistency. Does not broaden student_profiles RLS.';

revoke all on function public.list_placement_interview_appointment_identifiers(uuid)
  from public, anon;
grant execute on function public.list_placement_interview_appointment_identifiers(uuid)
  to authenticated;

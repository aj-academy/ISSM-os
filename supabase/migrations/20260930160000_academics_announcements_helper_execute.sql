-- Academics Announcements: grant authenticated EXECUTE on RLS helper used by
-- academic_announcements_select_coordinator. Without this grant, SELECT fails for
-- all roles because policy evaluation requires EXECUTE on the referenced function.
-- Function body, policies, and table grants are unchanged.

grant execute on function public.academic_announcements_coordinator_can_manage(
  text,
  uuid,
  uuid,
  uuid,
  uuid
) to authenticated;

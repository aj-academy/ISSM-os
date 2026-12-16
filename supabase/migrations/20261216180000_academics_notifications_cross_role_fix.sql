-- Additive, owner-approval-gated migration for Academics cross-role notifications:
-- 1. Allow assigned active FACULTY to emit assessment notifications via notification_caller_can_manage_assignments.
-- 2. Scope Coordinator/Admin notifications by campus, use role-appropriate CTAs (Coordinator -> /academics/coordinator/...),
--    and support DOCUMENT_REQUESTED / DOCUMENT_VERIFIED / DOCUMENT_REJECTED fan-out.
-- NOTE: Do NOT apply to Production without explicit Project Owner approval.

create or replace function public.notification_caller_can_manage_assignments(
  p_assignment_ids uuid[]
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when coalesce(array_length(p_assignment_ids, 1), 0) = 0 then false
      when not public.current_app_user_is_active() then false
      when public.is_academic_admin() then true
      when public.is_faculty_coordinator() then true
      when exists (
        select 1
        from public.faculty_assignments fa
        join public.faculty_profiles fp on fp.id = fa.faculty_profile_id
        where fa.id = any(p_assignment_ids)
          and fa.status = 'ACTIVE'
          and fp.user_id = auth.uid()
          and fp.status = 'ACTIVE'
          and fp.institution_id = public.current_app_user_institution_id()
      ) then true
      else false
    end;
$$;

revoke all on function public.notification_caller_can_manage_assignments(uuid[]) from public;
grant execute on function public.notification_caller_can_manage_assignments(uuid[]) to authenticated;

-- P0 regression fix: fail closed lead visibility for non–lead-ops readers.
-- Previous helper granted institution-wide SELECT to any admissions reader who
-- was not an explicit COUNSELLOR membership (open else-branch). That allowed
-- elevated/mis-tagged accounts and non-counsellor readers to see all college
-- leads via PostgREST/RLS even when the app intended assignment scope.
--
-- Canonical rule (aligned with app canManageLeadOps):
--   lead-ops manager → institution-authorized leads
--   everyone else who can read leads → only assigned_to_user_id = auth.uid()
--   unassigned leads → lead-ops only
--
-- Additive: does not delete history or rewrite assignment data.

create or replace function public.admissions_lead_row_visible(p_assigned_to_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when not public.is_admissions_leads_reader() then false
      when public.is_admissions_lead_ops_manager() then true
      else (
        p_assigned_to_user_id is not null
        and p_assigned_to_user_id = auth.uid()
      )
    end;
$$;

comment on function public.admissions_lead_row_visible(uuid) is
  'True when the current Admissions reader may see a lead row. Lead-ops managers see the institution; all other lead readers are limited to assigned_to_user_id = auth.uid(). Unassigned leads are lead-ops only.';

revoke all on function public.admissions_lead_row_visible(uuid) from public, anon;
grant execute on function public.admissions_lead_row_visible(uuid) to authenticated;

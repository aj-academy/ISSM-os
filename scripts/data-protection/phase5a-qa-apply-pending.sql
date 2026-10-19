-- Phase 5A QA-ONLY pending SQL (isolated project wfjfqrhrvfxhtehipnwv).
-- DO NOT run against production (ulfpefapjpglqrqbmgxp).
-- Apply only after explicit owner confirmation.
--
-- Context (readiness probe, 2026-10-19):
--   - Phase 5A tables + core RPCs already present on QA
--   - Gate B latch OFF
--   - Missing: list_data_protection_governance_institutions()
--
-- This file applies ONLY that missing SECURITY DEFINER RPC.
-- No bulk db push. No unrelated migrations. No production targets.

create or replace function public.list_data_protection_governance_institutions()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_items jsonb;
begin
  if auth.uid() is null or not public.is_canonical_global_super_admin() then
    raise exception 'DATA_PROTECTION_FORBIDDEN: canonical GLOBAL_SUPER_ADMIN required';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', i.id, 'name', i.name)
      order by i.name
    ),
    '[]'::jsonb
  )
  into v_items
  from public.institutions i
  where coalesce(i.status, 'ACTIVE') = 'ACTIVE';

  return jsonb_build_object('code', 'OK', 'items', v_items);
end;
$$;

revoke all on function public.list_data_protection_governance_institutions()
  from public, anon;
grant execute on function public.list_data_protection_governance_institutions()
  to authenticated;

comment on function public.list_data_protection_governance_institutions() is
  'Phase 5A GSA institution picker for retention UI. QA/prod apply via reviewed migration only.';

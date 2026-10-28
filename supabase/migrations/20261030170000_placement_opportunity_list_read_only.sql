-- Version 20261030170000.
-- Read-only placement opportunity listing.
--
-- Version note: earlier PR #276 filenames used 20261027120000,
-- 20261030120000, 20261030150000, and 20261030160000. Those versions are
-- reserved by other migrations (Assessment Center monitoring #286 owns
-- 20261030120000 / 20261030150000 / 20261030160000 on main).
-- This file keeps the same Placement SQL under 20261030170000. Do not reuse
-- the older versions.
--
-- list_own_placement_opportunities is STABLE. PostgREST runs it in a
-- read-only transaction. It calls placement_current_student_identity_id,
-- which called resolve_placement_journey_identity. That resolver INSERTs a
-- journey identity and raises SQLSTATE 25006 inside the read-only transaction.
--
-- This migration does not replace the opportunity-list body. Eligibility,
-- OPEN audience, registration window, institution scope, and grants stay as
-- defined in 20261006150000_placement_journey_identity.sql. The list stops
-- writing because its identity lookup no longer calls the resolver.
--
-- Deploy this migration before the application build that reports a load
-- failure for SQLSTATE 25006. Do not apply it to production without approval.
-- Do not apply it automatically from this change.
--
-- Recovery: restore the previous placement_current_student_identity_id body
-- from 20261006150000, and drop the two functions added below.
--   drop function if exists public.ensure_own_placement_journey_identity();
--   drop function if exists public.placement_own_journey_identity_state();
-- Restoring the previous body is not a data rollback. Identities created by
-- ensure_own_placement_journey_identity or respond_to_placement_drive stay.
--
-- Schema cache: placement_current_student_identity_id() keeps the same
-- signature. placement_own_journey_identity_state() and
-- ensure_own_placement_journey_identity() are new. The statement at the end
-- of this file runs: notify pgrst, 'reload schema'
-- It reloads the API schema cache only. It does not notify users.
-- There is one zero-argument signature for each function, so PostgREST has
-- no overload to choose between.

create or replace function public.placement_current_student_identity_id()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_profile uuid;
  v_id uuid;
begin
  if auth.uid() is null or not public.current_app_user_is_active() then
    return null;
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return null;
  end if;
  select sp.id into v_profile
  from public.student_profiles sp
  where sp.user_id = auth.uid()
    and sp.institution_id = v_inst
    and sp.status = 'ACTIVE';
  if v_profile is null then
    return null;
  end if;

  v_id := public.lookup_placement_journey_identity(v_inst, v_profile);
  if v_id is not null then
    return v_id;
  end if;

  -- Own profile id keeps OPEN-drive reads scoped to this student.
  -- It does not insert a journey identity.
  return v_profile;
end;
$$;

revoke all on function public.placement_current_student_identity_id() from public, anon;
grant execute on function public.placement_current_student_identity_id() to authenticated;

comment on function public.placement_current_student_identity_id() is
  'SECURITY DEFINER. Read-only. Returns the caller journey identity when one exists, otherwise the caller active profile id. Does not insert.';

create or replace function public.placement_own_journey_identity_state()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_profile uuid;
  v_id uuid;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_student() then
    return 'FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    return 'FORBIDDEN';
  end if;
  select sp.id into v_profile
  from public.student_profiles sp
  where sp.user_id = auth.uid()
    and sp.institution_id = v_inst
    and sp.status = 'ACTIVE';
  if v_profile is null then
    return 'FORBIDDEN';
  end if;
  v_id := public.lookup_placement_journey_identity(v_inst, v_profile);
  if v_id is null then
    return 'UNINITIALIZED';
  end if;
  return 'READY';
end;
$$;

revoke all on function public.placement_own_journey_identity_state() from public, anon;
grant execute on function public.placement_own_journey_identity_state() to authenticated;

comment on function public.placement_own_journey_identity_state() is
  'SECURITY DEFINER. Read-only. READY when the caller has a same-institution journey identity. UNINITIALIZED when the active profile has none. FORBIDDEN for anyone else. Does not insert.';

create or replace function public.ensure_own_placement_journey_identity()
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_inst uuid;
  v_profile uuid;
begin
  if auth.uid() is null
    or not public.current_app_user_is_active()
    or not public.is_student() then
    raise exception 'PLACEMENT_IDENTITY_FORBIDDEN';
  end if;
  v_inst := public.current_app_user_institution_id();
  if v_inst is null then
    raise exception 'PLACEMENT_IDENTITY_FORBIDDEN';
  end if;
  select sp.id into v_profile
  from public.student_profiles sp
  where sp.user_id = auth.uid()
    and sp.institution_id = v_inst
    and sp.status = 'ACTIVE';
  if v_profile is null then
    raise exception 'PLACEMENT_IDENTITY_FORBIDDEN';
  end if;
  return public.resolve_placement_journey_identity(v_inst, v_profile);
end;
$$;

revoke all on function public.ensure_own_placement_journey_identity() from public, anon;
grant execute on function public.ensure_own_placement_journey_identity() to authenticated;

comment on function public.ensure_own_placement_journey_identity() is
  'SECURITY DEFINER. Volatile. Idempotent. Creates the caller journey identity for an existing active profile via resolve_placement_journey_identity. Does not create profiles or auth users. Not used by opportunity listing.';

-- SQL Editor applies do not always reload PostgREST. This is the schema cache, not a user notification.
notify pgrst, 'reload schema';

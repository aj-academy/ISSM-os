-- Releases a confirmed student login link without merging Auth users.
-- Depends on 20261116191000 and 20261116211000. Apply after 20261116210000.
-- users.data_class default REAL in 20261116180000 is compatibility, not provenance.
-- Do not add restrictive operational RLS until historical rows are classified.
-- Do not apply to Production or shared QA without owner approval and a verified backup.
--
-- Rollback:
--   1. Restore public.placement_current_student_identity_id() from
--      supabase/migrations/20261030170000_placement_opportunity_list_read_only.sql.
--   2. Leave proposal rows in place. They are not operational student records.
--   3. Columns added below may stay. Dropping them is optional and must not cascade.

do $$
begin
  if to_regclass('public.student_login_link_proposals') is null
     or not exists (
       select 1
       from information_schema.columns
       where table_schema = 'public'
         and table_name = 'users'
         and column_name = 'data_class'
     ) then
    raise exception '20261116212000 requires 20261116180000, 20261116191000, and 20261116211000';
  end if;
end $$;

alter table public.student_login_link_proposals
  add column if not exists grant_created boolean not null default false;

alter table public.student_login_link_proposals
  drop constraint if exists student_login_link_proposals_grant_check;

alter table public.student_login_link_proposals
  add constraint student_login_link_proposals_grant_check
  check (access_grant_status in ('NOT_GRANTED', 'PENDING_RELEASE', 'RELEASED', 'REVOKED'));

create or replace function public.placement_current_student_identity_id()
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, public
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

  -- Only a confirmed link for this signed-in user where both users share the same verified data_class.
  -- Another student's id is never accepted from the caller.
  select p.placement_identity_id into v_id
  from public.student_login_link_proposals p
  join public.users cu on cu.id = p.canonical_user_id
  join public.users lu on lu.id = p.legacy_user_id
  where p.canonical_user_id = auth.uid()
    and p.institution_id = v_inst
    and lu.institution_id = v_inst
    and p.status = 'CONFIRMED'
    and p.access_grant_status = 'RELEASED'
    and p.placement_identity_id is not null
    and cu.data_class in ('REAL', 'TEST')
    and cu.data_class = lu.data_class
  limit 1;
  if v_id is not null then
    return v_id;
  end if;

  return v_profile;
end;
$$;

revoke all on function public.placement_current_student_identity_id() from public, anon;
grant execute on function public.placement_current_student_identity_id() to authenticated;

comment on function public.placement_current_student_identity_id() is
  'Caller journey identity, otherwise a RELEASED same-user login link, otherwise the caller profile id. Does not insert.';

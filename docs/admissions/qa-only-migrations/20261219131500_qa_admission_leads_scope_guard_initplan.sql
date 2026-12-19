-- ISSM College OS
-- QA-Only InitPlan Optimization for public.admission_leads RESTRICTIVE policy (admission_leads_scope_guard).
--
-- Target:
--   QA Supabase project ONLY (wfjfqrhrvfxhtehipnwv).
--   Stored in docs/admissions/qa-only-migrations/ (OUTSIDE supabase/migrations/) so it is
--   NEVER auto-executed in the Production release path (ulfpefapjpglqrqbmgxp).
--
-- Verified pre-migration QA policy (2026-12-19):
--   admission_leads_scope_guard (RESTRICTIVE, FOR ALL, TO authenticated):
--     USING:      operational_scope_visible(scope_id)
--     WITH CHECK: operational_scope_visible(scope_id)
--
-- Root cause of remaining ~1,980 ms latency per 5,023-row Admin/Manager scan on QA:
--   operational_scope_visible(scope_id) takes a per-row column argument (scope_id), forcing
--   PostgreSQL to evaluate current_app_user_is_active(), current_app_user_data_class(),
--   data_scopes lookup, and actor_belongs_to_scope(scope_id) once for every scanned lead row.
--
-- Logically equivalent, fail-closed InitPlan rewrite:
--   1. public.current_actor_allows_null_scope() -> boolean
--      Evaluates: current_app_user_is_active() AND coalesce(current_app_user_data_class(), 'UNKNOWN') <> 'TEST'
--      Exact match to operational_scope_visible(NULL).
--   2. public.current_actor_visible_scope_ids() -> uuid[]
--      Precomputes once per statement the exact set of data_scopes.id rows in
--      current_app_user_institution_id() satisfying operational_scope_visible(s.id) for auth.uid().
--      Returns '{}' (empty array) whenever user is inactive or unauthenticated (fail-closed).
--   3. Rewrite admission_leads_scope_guard USING & WITH CHECK:
--        (scope_id is null and (select public.current_actor_allows_null_scope()))
--        or (scope_id is not null and scope_id = any((select public.current_actor_visible_scope_ids())))
--
-- Exact rollback file:
--   docs/admissions/rollbacks/20261219131500_qa_admission_leads_scope_guard_initplan.rollback.sql

begin;

create or replace function public.current_actor_allows_null_scope()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select (select public.current_app_user_is_active())
     and coalesce((select public.current_app_user_data_class()), 'UNKNOWN') <> 'TEST';
$$;

revoke all on function public.current_actor_allows_null_scope() from public, anon;
grant execute on function public.current_actor_allows_null_scope() to authenticated;

comment on function public.current_actor_allows_null_scope() is
  'Zero-argument STABLE InitPlan helper matching operational_scope_visible(NULL). Fail-closed for inactive or TEST actors.';

create or replace function public.current_actor_visible_scope_ids()
returns uuid[]
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    array(
      select s.id
      from public.data_scopes s
      where (select public.current_app_user_is_active())
        and s.institution_id = (select public.current_app_user_institution_id())
        and (
          (
            s.kind = 'TEST'
            and coalesce((select public.current_app_user_data_class()), 'UNKNOWN') = 'TEST'
            and exists (
              select 1
              from public.data_scope_memberships m
              where m.scope_id = s.id
                and m.user_id = (select auth.uid())
            )
          )
          or (
            s.kind = 'REAL'
            and coalesce((select public.current_app_user_data_class()), 'UNKNOWN') <> 'TEST'
            and (
              coalesce((select public.current_app_user_data_class()), 'UNKNOWN') = 'UNKNOWN'
              or exists (
                select 1
                from public.data_scope_memberships m
                where m.scope_id = s.id
                  and m.user_id = (select auth.uid())
              )
            )
          )
        )
    ),
    '{}'::uuid[]
  );
$$;

revoke all on function public.current_actor_visible_scope_ids() from public, anon;
grant execute on function public.current_actor_visible_scope_ids() to authenticated;

comment on function public.current_actor_visible_scope_ids() is
  'Zero-argument STABLE InitPlan helper returning all data_scopes.id visible to auth.uid() in current_app_user_institution_id(). Exact set-equivalent to operational_scope_visible(scope_id) for non-null scope_id.';

alter policy admission_leads_scope_guard
  on public.admission_leads
  to authenticated
  using (
    (scope_id is null and (select public.current_actor_allows_null_scope()))
    or (scope_id is not null and scope_id = any((select public.current_actor_visible_scope_ids())::uuid[]))
  )
  with check (
    (scope_id is null and (select public.current_actor_allows_null_scope()))
    or (scope_id is not null and scope_id = any((select public.current_actor_visible_scope_ids())::uuid[]))
  );

commit;

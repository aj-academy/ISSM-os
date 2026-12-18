-- PRODUCTION MANUAL APPLY (owner / NIKHILESH)
-- Project: ulfpefapjpglqrqbmgxp
-- Execution order: AFTER 20261218140000 (already applied). Do not modify that migration.
-- Preferred guarded path after PR merge:
--   ISSM_SQL_PROJECT_REF=ulfpefapjpglqrqbmgxp
--   ISSM_SQL_PROJECT_CONFIRMATION=ulfpefapjpglqrqbmgxp
--   CONFIRM_PRODUCTION_MIGRATION=ulfpefapjpglqrqbmgxp
--   node scripts/apply-remote-migrations.mjs apply-one 20261218180000_academic_setup_masters_admin_write.sql
-- Or execute the SQL below via Management API / SQL editor.
-- ISSM College OS â€” Academic Setup institution-master write RLS for Academics Admin
-- Migration: 20261218180000_academic_setup_masters_admin_write.sql
--
-- Root cause addressed:
--   Migration 20261218140000 restored campus-scoped write for batches, sections, and
--   student_profiles. Institution-wide Academic Setup masters (programmes, academic_years,
--   semesters, subjects, specializations) still rely on the historical
--   *_write_super_admin policy bodies that phase08f rewrote in place to
--   public.is_academic_admin(). Production audits after client handover still saw
--   Academics MODULE_ADMIN archive/status updates fail when those policy bodies were
--   missing, drifted back to public.is_super_admin() (GSA-only), or were ambiguous.
--
-- This migration makes write authority explicit and idempotent:
--   1. GSA write policies use public.is_global_super_admin() / public.is_super_admin().
--   2. Academics MODULE_ADMIN gets dedicated institution-scoped write policies.
--   3. Batches/sections campus write policies from 20261218140000 are reasserted.
--
-- Security guarantees:
--   - RLS remains enabled and forced.
--   - No unrestricted DELETE grants (masters remain INSERT/UPDATE only).
--   - Campus isolation for batches/sections preserved via operational_row_campus_visible.
--   - REAL/TEST isolation unchanged (no data_class rewrite here).
--   - Existing rows and relationships are not modified.

-- ---------------------------------------------------------------------------
-- Helper: recreate GSA + Academics Admin write pair for institution masters
-- ---------------------------------------------------------------------------

-- Programmes
drop policy if exists programmes_write_super_admin on public.programmes;
create policy programmes_write_super_admin
on public.programmes
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists programmes_write_academic_admin on public.programmes;
create policy programmes_write_academic_admin
on public.programmes
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
);

comment on policy programmes_write_academic_admin on public.programmes is
  'Academics MODULE_ADMIN institution-scoped write for programmes. GSA uses programmes_write_super_admin.';

-- Academic years
drop policy if exists academic_years_write_super_admin on public.academic_years;
create policy academic_years_write_super_admin
on public.academic_years
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists academic_years_write_academic_admin on public.academic_years;
create policy academic_years_write_academic_admin
on public.academic_years
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
);

comment on policy academic_years_write_academic_admin on public.academic_years is
  'Academics MODULE_ADMIN institution-scoped write for academic years. GSA uses academic_years_write_super_admin.';

-- Semesters
drop policy if exists semesters_write_super_admin on public.semesters;
create policy semesters_write_super_admin
on public.semesters
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists semesters_write_academic_admin on public.semesters;
create policy semesters_write_academic_admin
on public.semesters
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
);

comment on policy semesters_write_academic_admin on public.semesters is
  'Academics MODULE_ADMIN institution-scoped write for semesters. GSA uses semesters_write_super_admin.';

-- Subjects
drop policy if exists subjects_write_super_admin on public.subjects;
create policy subjects_write_super_admin
on public.subjects
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists subjects_write_academic_admin on public.subjects;
create policy subjects_write_academic_admin
on public.subjects
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
);

comment on policy subjects_write_academic_admin on public.subjects is
  'Academics MODULE_ADMIN institution-scoped write for subjects. GSA uses subjects_write_super_admin.';

-- Specializations
drop policy if exists specializations_write_super_admin on public.specializations;
create policy specializations_write_super_admin
on public.specializations
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists specializations_write_academic_admin on public.specializations;
create policy specializations_write_academic_admin
on public.specializations
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
);

comment on policy specializations_write_academic_admin on public.specializations is
  'Academics MODULE_ADMIN institution-scoped write for specializations. GSA uses specializations_write_super_admin.';

-- ---------------------------------------------------------------------------
-- Reassert batches/sections campus write from 20261218140000 (idempotent)
-- ---------------------------------------------------------------------------
drop policy if exists batches_write_academic_admin_campus on public.batches;
create policy batches_write_academic_admin_campus
on public.batches
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
);

drop policy if exists sections_write_academic_admin_campus on public.sections;
create policy sections_write_academic_admin_campus
on public.sections
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_academic_admin())
  and not (select public.is_global_super_admin())
  and public.operational_row_campus_visible(campus_id)
);

-- Keep GSA write policies on batches/sections explicit (do not rely on phase08f rewrite).
drop policy if exists batches_write_super_admin on public.batches;
create policy batches_write_super_admin
on public.batches
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);

drop policy if exists sections_write_super_admin on public.sections;
create policy sections_write_super_admin
on public.sections
for all
to authenticated
using (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
)
with check (
  (select public.current_app_user_is_active())
  and institution_id = (select public.current_app_user_institution_id())
  and (select public.is_global_super_admin())
);


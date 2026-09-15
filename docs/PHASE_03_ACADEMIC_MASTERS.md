# Phase 3 — Academic Masters (ACAD-01)

## Schema

New migration: `supabase/migrations/20260912160000_academic_masters.sql`

Tables:

- `programmes`
- `academic_years`
- `batches` (belongs to programme; optional `academic_year_id`)
- `semesters` (belongs to programme, positive `sequence_no`)
- `sections` (batch + semester)
- `subjects` (programme; optional semester)
- `specializations` (optional master until DEC-01)

Phase 2 `user_role_scopes` now has foreign keys to programme, batch, semester, and section. `department_key` stays unresolved.

No ISSM business names are seeded.

## Hierarchy

College → Programme → Academic Year / Batch → Semester → Section → Subject

Academic Year and Batch remain separate. DEC-01 will confirm ISSM naming.

Impossible combinations are rejected in the service layer and by database triggers:

- section batch/semester must share a programme
- subject semester must belong to the same programme
- related rows must share the session institution

## Authorization

- Super Admin: create, update, archive/reactivate inside their institution
- Faculty Coordinator: read only
- Faculty / Student: no direct master-table access
- Coordinator write is not approved
- `institution_id` always comes from the session

## RLS

Every master table has RLS enabled and forced. Policies use `is_super_admin()` and `is_faculty_coordinator()`. There is no authenticated-read-all policy. Delete grants are not given.

## Routes

- `/academics/super-admin` — dashboard link
- `/academics/super-admin/academic` — tabbed masters UI

## Validation

Zod on the server: required codes/names, date order, UUIDs, positive semester sequence, trimmed strings.

## Audit

`MASTER_CREATED`, `MASTER_UPDATED`, `MASTER_ARCHIVED`, `MASTER_REACTIVATED`  
Entity types: `PROGRAMME`, `ACADEMIC_YEAR`, `BATCH`, `SEMESTER`, `SECTION`, `SUBJECT`, `SPECIALIZATION`

Audit writes still require the service-role key. If it is missing, the business write still succeeds and the audit skip is logged.

## Tests

Unit tests cover validation, hierarchy, authorization, pagination, migration guarantees, and audit action names.

Live Supabase tests remain skipped until a development project is connected.

## Unresolved DEC-01

Do not enter production master data until ISSM confirms:

- programme names/codes
- academic year vs batch naming
- semester labels and count
- section naming
- whether specialization is used

## Live-test status

PENDING — SUPABASE DEVELOPMENT PROJECT CONNECTION

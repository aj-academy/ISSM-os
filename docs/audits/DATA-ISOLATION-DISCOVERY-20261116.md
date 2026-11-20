# ISSM Data Isolation Discovery (2026-11-16)

**Status:** Code inspection only — **not** a Production deletion inventory.  
**Mode:** Read-only discovery for `feature/issm-data-isolation-student-faculty-20261116`.  
**Production deletions:** NONE authorized / NONE executed.

## Executive finding

Isolation today is mostly **convention and environment guards**, not a unified REAL/TEST data model.

- No `account_category` / `data_scope` columns were found.
- The only DB boolean flag found for “test” data is **`admission_integration_intake_events.is_test`**.
- `@issm.test` is a **credential convention**, not a stored user classification flag.
- GSA user directories, dashboard KPIs, and platform data counts **do not filter** `@issm.test` or `DEMO_*` rows.
- RLS is institution/role-based, **not** test-aware.

## Classification mechanisms found

| Mechanism | Location | Notes |
|-----------|----------|-------|
| `admission_integration_intake_events.is_test` | admissions migrations + intake engine | Skips lead creation when true; not on leads/applications |
| `@issm.test` email convention | docs + Auth/users.email | DEV UI vs SECURITY_E2E; not a DB flag |
| Programme-code heuristics | `src/lib/academic/client-programmes.ts` | `TEST_*`, `DEVTEST`, `DUMMY`, `UAT_*`, `AAA` |
| Optional `TEST_*` masters | `scripts/provision-dev-identities.mjs` | Opt-in via `PROVISION_ACADEMIC_TEST_FIXTURES=1` |
| `DEMO_*` placement codes | `scripts/seed-placement-demo-data.mjs` | Same `placement_*` tables as real data |
| `DEV-UAT` tag | `scripts/seed-admissions-uat-data.mjs` | Admissions funnel seed tag |
| Client-only demo IDs | `src/lib/academic/local-demo.ts` | Not persisted on shared Production paths |
| HR `SYNTHETIC_TEST` | HR biometric import source enum | Import provenance only |
| Archive reason `TEST_DATA` | admissions validation | Manual label |
| Project write guards | `scripts/lib/production-identity-guard.mjs` | Blocks writes to Production project ref |

## Seed / provision sources (cleanup candidates — IDs not counted)

| Script | Creates |
|--------|---------|
| `scripts/provision-dev-identities.mjs` | Auth + users + optional TEST academic fixtures |
| `scripts/seed-placement-demo-data.mjs` | `DEMO_*` placement graph |
| `scripts/seed-admissions-uat-data.mjs` | `DEV-UAT` admissions rows |
| `scripts/provision-admissions-uat-identities.mjs` | Extra admissions `@issm.test` identities |
| `scripts/seed-academics-client-review-demo.mjs` | `*.demo@issm.example` students |
| `scripts/academics-final-closure-seed-demo.mjs` | MBA/PGPM demo baseline |
| `scripts/provision-must-campus-qa.mjs` | MUST campus `@issm.test` identities |
| `scripts/qa/pr301-qa-identity-provision.mjs` | QA UI identity set |
| `scripts/recover-production-demo-accounts.mjs` | Password recovery only (allowlisted `@issm.test`) |

## Gaps for REAL vs TEST product isolation

1. No first-class REAL/TEST dimension on `users`, students, leads, or placements.
2. Shared tables: DEMO/TEST/UAT rows inflate GSA KPIs and platform data.
3. No RLS-level test exclusion.
4. Academic dummy cleanup is heuristic (`isProvenDummyProgrammeCode`), not authoritative.
5. `is_test` is narrow (intake receipts only).
6. Environment guards protect the **project**, not row-level classification inside a project.
7. Client-review `@issm.example` students are outside `@issm.test` guards.

## Key enforcement targets (future implementation)

| Area | Files |
|------|--------|
| GSA users list | `src/server/services/global-admin/platform-access.ts` |
| GSA dashboard KPIs | `src/server/services/global-admin/dashboard.ts` |
| Platform data counts | `src/server/services/global-admin/platform-data.ts` |
| Outbound email block | `src/lib/email/outbound-recipient-policy.ts` (already blocks synthetic domains) |
| Identity docs | `docs/DEVELOPMENT_IDENTITIES.md`, `docs/TEST_IDENTITIES.md` |

## Production deletion readiness

| Item | Status |
|------|--------|
| Verified dummy record counts | **BLOCKED** — requires authorized read-only DB inventory |
| Deletion allowlist of IDs | **NOT READY** |
| Cascade / FK graph with live counts | **NOT READY** |
| Backup/restore proof | **OWNER REQUIRED** before any destructive action |
| Deletions executed | **NONE** |

## Student dual-module + faculty profile (code findings)

| Topic | Finding |
|-------|---------|
| Auth model | One Supabase Auth user; `student_profiles.user_id` + placement identity mapping — not two passwords |
| ModuleSwitcher (before) | Always linked to `MODULE_DASHBOARD` (admin dashboards) |
| ModuleSwitcher (after) | When `roleLabel === "Student"`, uses `workspaceForModuleRole(..., "STUDENT")` → `/academics/student` and `/placements/my-drives` |
| Faculty profile (before) | Read-only; `updateFaculty` admin-only; no own-update RLS |
| Faculty profile (after) | `updateOwnFacultyProfile` + form; migration adds own-update RLS + institution-field guard |

## Implementation progress (local branch — not Production)

| Item | Status |
|------|--------|
| `users.data_class` migration prepared | YES — `20261116180000_data_class_and_faculty_self_profile.sql` (not applied to Prod/QA) |
| GSA directory/KPI exclude `@issm.test` | YES — server-side `applyExcludeSyntheticEmails` |
| Full REAL/TEST RLS across all tables | PARTIAL — identity column + GSA exclusion; row-scope isolation incomplete |
| Deletion manifest SQL (read-only) | YES — `docs/audits/DUMMY-DATA-DELETION-MANIFEST-20261116.sql` |
| Verified Production dummy counts | **BLOCKED** — no authorized DB inventory run |
| Deletions executed | **NONE** |

## Recommended next steps

1. Apply migration only on local/Preview after owner approval for shared QA.
2. Extend TEST scope to leads/placements/attendance writes + RLS.
3. Run read-only inventory SQL; fill deletion manifest counts; obtain backup proof before any cleanup.
4. Owner-approved Production release of app changes separately from any deletion.

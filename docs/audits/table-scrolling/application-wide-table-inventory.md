# Application-wide table inventory

**Repo checkout:** `E:\ISSM-global-table-scroll-fix` @ `fix/application-wide-table-overflow`  
**Base main:** `0b0225d` (PR #314 merged)

Status legend: **PASS** / **FAIL** / **PARTIAL** / **NOT TESTED** / **BLOCKED** (no QA auth) / **N/A**

Browser live statuses below reflect post-fix fixture coverage for shared shells; authenticated module routes remain **BLOCKED** until QA GSA password recovery is approved.

## Pattern catalog

| ID | Pattern | Shared component / CSS | H scroll owner | V scroll owner | Sticky |
|----|---------|------------------------|----------------|----------------|--------|
| A | IssmDataTable | `issm-data-table.tsx` + `.issm-datatable*` | `__scroll` | `__scroll` (bounded) | yes |
| B | PlacementTable | `placement-table.tsx` + `.issm-table-wrap` | wrap | wrap (bounded; opt-out) | yes |
| C | AdmissionsDataTable | `section-card.tsx` + adm sticky | wrap | wrap when sticky | yes |
| D | Academic wrap | `.academic-table-wrap` local markup | wrap | wrap | yes |
| E | People lists | `people-workspace.tsx` + `.issm-table-wrap` | wrap | wrap | yes |
| F | Super Admin inline | local `overflow-x-auto` | local div | page `.issm-content` | mixed |
| G | `.issm-table-scroll` | CSS helper | helper | page | no |
| H | Ad-hoc tables | page-local | local | page | rare |
| I | DataTableShell | composition only | child | child | N/A |

## Global Super Admin

| Route | Component | Pattern | Browser | Notes |
|-------|-----------|---------|---------|-------|
| `/super-admin/users` | `users-workspace` → IssmDataTable | A | PARTIAL (fixture PASS) | Reported production defect; shared CSS fix |
| `/super-admin/roles` | roles/modules/permissions workspaces | F | NOT TESTED | Benefits from shell minmax |
| `/super-admin/audit` | `audit-workspace` | F | NOT TESTED | |
| `/super-admin/data` | `platform-data-workspace` | F | NOT TESTED | |
| `/super-admin/storage` | `platform-storage-workspace` | F | NOT TESTED | |
| `/super-admin/data-protection/*` | data-protection workspaces | F | NOT TESTED | |
| `/super-admin/module-access` | select UI + AcademicPagination | N/A | N/A | No data grid |
| Campuses workspace | `campuses-workspace` | F | N/A | Component exists; no route import |

## Admissions (representative)

| Area | Pattern | Browser |
|------|---------|---------|
| Leads, Applications, Confirmed, Counselling, Fees, Offers, Interviews, Team, Reports, Imports, Duplicates, Work queues | C | BLOCKED (auth) — shell already had minmax; wrap has min-w-0 |
| Deletion requests / automation / vendors admin | H | BLOCKED |
| Vendor portal components | — | N/A (no `<table>` under vendor-portal) |

## Academics (representative)

| Area | Pattern | Browser |
|------|---------|---------|
| Students / Faculty people lists | E | BLOCKED |
| Academic masters / readiness | D | BLOCKED |
| Attendance / assessments / documents / announcements | D | BLOCKED |
| Marks / teaching assignments / mappings | D+G | BLOCKED |
| Timetable week grid | H (CSS grid) | BLOCKED — not a list DataTable |

## Placements (representative)

| Area | Pattern | Browser |
|------|---------|---------|
| Drives, Companies, Eligibility, Interviews, Offers, Joinings, Reports, Student data, Attendance, Assessments, Selection | B | PARTIAL (fixture wrap PASS) |
| Placement team / role summaries / overall placed | H | NOT TESTED |

## Faculty / Student / Other

| Workspace | Pattern | Browser |
|-----------|---------|---------|
| Faculty Academics desks | D/G | BLOCKED |
| Student Academics / results | D/G | BLOCKED |
| Module administration (GSA) | F / N/A | NOT TESTED |

## Totals (discovery)

| Metric | Count |
|--------|------:|
| Distinct table UI patterns | 9 |
| Implemented routes/areas inventoried | ~60+ |
| Orphan table workspace (no route) | 1 (`SuperAdminCampusesWorkspace`) |
| Vendor portal HTML tables | 0 |

Live authenticated PASS counts are deferred to `qa-browser-results.md`.

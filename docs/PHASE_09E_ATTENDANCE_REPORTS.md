# Phase 9E — Academics Attendance Reports & Exports

Builds on Phase 9A foundation and Phase 9D final policy. Reports and CSV exports do **not** change marking semantics.

## Student statuses (final)

| Code | Label | Academic % |
|------|-------|------------|
| PRESENT | Present | Attended |
| ABSENT | Absent | Not attended |
| OD | OD (Official Duty / Approved Leave) | Attended |

**LEAVE is not a student attendance status.** Historical 9A “UNRESOLVED LEAVE” is superseded by 9D/9E — use **OD** for institution-approved absence that counts as attended.

Canonical helpers: `src/lib/attendance/policy.ts`, types in `src/types/attendance.ts`.

## Academic attendance percentage

- **Scope:** `PERIOD_WISE` sessions with `conduct_status = CONDUCTED` only.
- **Formula:** `(PRESENT + OD) / (PRESENT + OD + ABSENT) × 100`, rounded to two decimals.
- **Threshold:** default **75%** (`DEFAULT_ATTENDANCE_THRESHOLD_PERCENT`). Institution override: `academics.attendance.threshold_percent`.
- **Shortage:** strictly **below** 75% (`meetsThreshold === false`). Exactly 75% meets the requirement.
- **No countable sessions:** `ok: false`, `percentage: null` — not treated as 0% shortage.

## Daily presence (separate from academic %)

`TWICE_DAILY` mode tracks section presence by civil date:

| Slot | Default local time |
|------|-------------------|
| Morning | 09:00 |
| Afternoon | 13:30 |

Morning/afternoon rows are **never** included in the academic percentage denominator. There is **no whole-day inference** from one slot to the other.

## Session conduct (denominator exclusion)

These `conduct_status` values exclude the session from academic % (and are surfaced in UI via `displayConductOrLifecycle`):

- `NO_CLASS`
- `FACULTY_LEAVE`
- `COLLEGE_LEAVE`
- `CANCELLED`

Only `CONDUCTED` period-wise sessions contribute.

## Lifecycle (pending reports)

Orthogonal to conduct:

- `DRAFT` → display **Draft** (pending marking/submit)
- `SUBMITTED` / `LOCKED` → display **Submitted**

## Report kinds & filters

Query parsing: `src/lib/attendance/report-query.ts`

| Kind | Purpose |
|------|---------|
| `shortage` | Students below threshold in range |
| `subject` | Subject-wise academic % |
| `section` | Section roster % (requires `sectionId`) |
| `period` | Period session conduct + workflow |
| `daily` | Morning/afternoon presence |
| `pending` | Draft vs submitted sessions |
| `corrections` | Correction queue |

- Civil dates: `YYYY-MM-DD`.
- `fromDate` must be ≤ `toDate`.
- Maximum inclusive range: **120 days** (`ATTENDANCE_REPORT_MAX_RANGE_DAYS`).

## Role matrix (view / export)

| Role | Reports & CSV export |
|------|----------------------|
| Academic `MODULE_ADMIN` | Yes (institution) |
| `FACULTY_COORDINATOR` | Yes (coordinator scope) |
| `FACULTY` | Marking only — **not** report viewer |
| `STUDENT` | Own entries only — **not** reports |

Enforced by `requireReportViewer()` → `requireAttendanceOversight()` in `src/server/services/attendance/reports.ts` and `src/app/api/attendance/export/route.ts`.

## CSV export security

- Built with `toCsv` / `escapeCsvCell` (`src/lib/imports/csv.ts`): formula-prefix cells (`=`, `+`, `-`, `@`) are neutralized.
- Response: `Content-Disposition: attachment`, `text/csv; charset=utf-8`.
- UTF-8 BOM (`\uFEFF`) is applied in `exportAttendanceReportCsv` only (not inside `toCsv`).
- Export headers avoid email, mobile, and address fields.
- Audit: `ATTENDANCE_REPORT_EXPORTED` via `writeAuditLog`.

API: `GET /api/attendance/export?kind=…&from=…&to=…`

## Tests

- `tests/unit/attendance.reports.9e.test.ts` — ATT-REPORT-01 … ATT-REPORT-20
- `tests/unit/attendance.export.security.test.ts` — static export/route contracts

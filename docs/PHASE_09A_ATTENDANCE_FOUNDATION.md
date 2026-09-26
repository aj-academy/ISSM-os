# Phase 9A — Academics Attendance Foundation

Foundation for Academic Attendance (not Placement drive attendance).

**UI is out of scope for 9A.** Marking pages, student dashboards, coordinator approval screens, reports, and notifications belong to later phases.

## Modes

### TWICE_DAILY

Section attendance for a civil date with business slots:

| Slot | Default institution-local time |
|------|--------------------------------|
| MORNING | 09:00 |
| AFTERNOON | 13:30 |

Slots are business labels, not second-precision gates. Actual marking time is stored separately (`marked_at`).

Uniqueness: one session per `(institution, section, attendance_date, daily_slot)`.

### PERIOD_WISE

Attendance for a scheduled class occurrence:

- `timetable_entry_id` + civil `attendance_date`
- `faculty_assignment_id` / subject / programme / batch / semester / section from the existing assignment

No second timetable model. Occurrences remain `(timetable_entry_id, date)` as in Phase 7.

Uniqueness: one session per `(institution, timetable_entry_id, attendance_date)`.

## Statuses (foundation snapshot — see 9D/9E for final policy)

| Code | Label | Threshold meaning |
|------|-------|-------------------|
| PRESENT | Present | Attended |
| ABSENT | Absent | Not attended |
| OD | OD | Attended (Official Duty / Approved Leave) |

**LEAVE is not an active student status.** Phase 9D/9E removed LEAVE from the product model; approved institutional absence is recorded as **OD**. Final rules, conduct exclusions, reports, and exports are documented in:

- `docs/PHASE_09E_ATTENDANCE_REPORTS.md` (reports, CSV, 120-day range, role matrix)
- `src/lib/attendance/policy.ts` (canonical formula and threshold)

## Threshold

Default: **75%**, centralized in `src/lib/attendance/policy.ts` as `DEFAULT_ATTENDANCE_THRESHOLD_PERCENT`.

Institution override key (app_settings): `academics.attendance.threshold_percent`.

Do not hard-code 75 in UI components.

Academic percentage uses `(PRESENT + OD) / (PRESENT + OD + ABSENT)` on **PERIOD_WISE** + **CONDUCTED** sessions only (see 9E).

## Submission and lock

Lifecycle: `DRAFT` → `SUBMITTED` / `LOCKED`.

- Before submit: authorized markers may edit entries.
- After submit: database trigger blocks direct entry updates unless the correction RPC sets a transaction-local flag.
- Sessions cannot be reopened to `DRAFT`.

## Corrections

Post-submit flow:

1. Request correction (original status, requested status, **mandatory reason**)
2. Status `PENDING`
3. `FACULTY_COORDINATOR` (in academic scope) approves or rejects
4. Academic `MODULE_ADMIN` retains the same supervisory access pattern as other Academics tables via `is_academic_admin()` — not a new invented privilege
5. Faculty cannot approve their own request
6. Approve RPC atomically updates entry + marks request `APPROVED`
7. Reject leaves the entry unchanged

One `PENDING` correction per entry (partial unique index).

## Roles

| Role | Responsibility |
|------|----------------|
| MODULE_ADMIN (Academics) | View/manage in institution; oversight |
| FACULTY_COORDINATOR | Scope view; correction approve/reject |
| FACULTY | Mark/submit for assigned classes; request corrections |
| STUDENT | View own entries only |

## Data model

- `academic_attendance_sessions`
- `academic_attendance_entries`
- `academic_attendance_correction_requests`

Roster source of truth: ACTIVE `student_academic_enrolments` for the session section.

Timezone: `institutions.timezone` (nullable). Civil attendance dates use institution-local today helpers from timetable services when resolving “today”.

## Audit actions

`ATTENDANCE_SESSION_CREATED`, `ATTENDANCE_MARKED`, `ATTENDANCE_SESSION_SUBMITTED`, `ATTENDANCE_CORRECTION_REQUESTED`, `ATTENDANCE_CORRECTION_APPROVED`, `ATTENDANCE_CORRECTION_REJECTED`, `ATTENDANCE_CORRECTED` via existing `writeAuditLog`.

## Migration

`supabase/migrations/20260922120100_academics_attendance_foundation.sql`

Follow-up (required on DEV after foundation):

`supabase/migrations/20260922130100_academics_attendance_rls_helpers.sql`

Breaks sessions↔entries RLS recursion via SECURITY DEFINER helpers.

Not applied to production as part of Phase 9A authoring.

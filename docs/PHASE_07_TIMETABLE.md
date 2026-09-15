# Phase 7 — Timetable

ACAD-06 academic timetable. Notification records and email sending are implemented in Phase 8. See `docs/PHASE_08_NOTIFICATION_EMAIL_ENGINE.md`.

TT-01 status: **PASS (code architecture)**. Phase 8A commits timetable write, required in-app fan-out, and optional email queue in one PostgreSQL RPC. Live DB/RLS and live Resend remain skipped until credentials exist.

## Schema

New migration: `supabase/migrations/20260912230000_timetable.sql`

### `timetable_entries`

Bound to `faculty_assignment_id`. Programme, batch, semester, section, subject, and faculty come from the assignment. The timetable does not store a second mapping.

Statuses: `DRAFT`, `PUBLISHED`, `ARCHIVED`.

Schedule types: `WEEKLY`, `ONE_OFF`.

Day of week: **ISO 8601, 1 = Monday … 7 = Sunday**. This is the only convention. Do not use JavaScript `Date.getDay()` (0 = Sunday) without converting.

Times are institution wall-clock `TIME`. Dates are civil `DATE`. Audit timestamps stay `timestamptz`.

### `timetable_exceptions`

One row per `(timetable_entry_id, exception_date)`.

Types: `CANCELLED`, `RESCHEDULED`.

Reschedule requires `new_end_time > new_start_time`. Cancelled rows keep replacement times null.

No user-facing DELETE. Archive the base entry.

## Weekly schedule

Requires `day_of_week` and `effective_from`. Optional `effective_to >= effective_from`. Must not set `specific_date`.

A weekly class applies to a civil date when:

- ISO weekday matches
- date ≥ `effective_from`
- date ≤ `effective_to` if present

## One-off schedule

Requires `specific_date`. Used for special or make-up sessions.

## Exceptions

Cancellation and reschedule change **one occurrence** of a published weekly entry. The base row is not rewritten. Resolution is a read-time transform.

## Conflict engine

Mandatory on **PUBLISH** and **RESCHEDULE**. Drafts may coexist.

Overlap: `new.start < existing.end AND new.end > existing.start`.

Conflict if overlapping time and any of:

- same section
- same faculty
- same non-empty room

Weekly vs weekly: same weekday and overlapping effective ranges.

One-off vs weekly: weekly applies on the one-off date.

A cancelled occurrence on that date does not conflict.

## Publication

- `DRAFT`: managers only. Hidden from faculty/student timetable. No Phase 8 context delivery.
- `PUBLISHED`: visible to affected faculty and students.
- `ARCHIVED`: history only.

Published updates re-authorize, re-validate, conflict-check, increment `version`, and audit before/after.

## Optimistic concurrency

Mutations send `expectedVersion`. Update succeeds only when stored version matches. Otherwise `CONFLICT`: “The timetable was changed by another user. Refresh and try again.”

## Authorization

| Role | Access |
|---|---|
| Super Admin | Manage institution timetable |
| Coordinator | Manage only when the assignment is inside `user_role_scopes` |
| Faculty | Read own **PUBLISHED** entries |
| Student | Read **PUBLISHED** entries matching own ACTIVE enrolment |

Faculty and students cannot write. Browser `facultyId` / `sectionId` / `studentId` are not authorization.

Ending an ACTIVE faculty assignment is blocked if future PUBLISHED timetable remains.

Faculty deactivation does **not** auto-end assignments or timetable. Publishing rejects inactive faculty.

## RLS

Enabled and forced on both tables. No DELETE grants.

Student visibility uses `student_can_see_timetable_assignment` (SECURITY DEFINER, `auth.uid()` via `current_student_profile_id()`).

Faculty visibility uses `current_faculty_profile_id()` and `status = PUBLISHED`.

Coordinator policies join the assignment and `coordinator_has_scope(...)`.

## SECURITY DEFINER helpers (new)

| Function | Why |
|---|---|
| `student_can_see_timetable_assignment` | Students cannot SELECT `faculty_assignments` |
| `timetable_class_labels` | Names only for visible entries; no phone/email |
| `timetable_faculty_is_active_for_assignment` | Coordinators cannot SELECT `faculty_profiles` |
| `timetable_recipient_user_ids` | Phase 8 recipient IDs only |

All pin `search_path = public`, check active session user, restrict EXECUTE to `authenticated`.

## Phase 8 integration

`buildTimetableChangeContext(...)` runs **after** a successful write. It returns event type, entry id, faculty user id, student user ids, class context, optional date, and CTA `/academics/student/timetable`.

It does **not** create notifications, email rows, or send Resend mail.

Documented on publish preview: “Timetable communications pending Phase 8 integration.”

Recipients: ACTIVE enrolments matching the assignment dimensions + ACTIVE faculty user. Inactive/suspended users excluded. IDs deduplicated.

## Dashboard integration

Today’s Classes appears only when `institutions.timezone` is set. The civil date is computed with that IANA timezone. If timezone is missing, dashboards show “Timetable available” and a CTA. They do not invent today or hardcode `Asia/Kolkata`.

## Timezone behavior

Timetable create/edit uses user-supplied civil dates and wall-clock times. Automatic today metrics require a configured institution timezone.

## Tests

Offline: TT-BASE, TT-PUB (source/RLS text), TT-CONFLICT, TT-EX, TT-HIST, TT-CONCUR, TT-MAP, TT-NOTIFY, SEC-TT.

Live RLS tests: **SKIPPED — SUPABASE NOT CONFIGURED**.

## Faculty assignment-end interaction

`endFacultyAssignment()` now checks for future PUBLISHED timetable and returns CONFLICT if any remain. Historical classes stay.

## Known future risk

If a mapped faculty becomes inactive while published future classes exist, those classes remain until a manager archives or the client decides deactivation policy.

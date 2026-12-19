# PR #428 — Final consolidated validation (hotfix + Class Teacher / Mentor)

Developer: NIKHILESH  
Branch: `fix/nikhilesh-academics-workflow-stabilization`  
QA project: `wfjfqrhrvfxhtehipnwv`  
Date: 2026-12-14

## 1. CI failure corrections (run 49241335069 @ a203a599)

| Test | Root cause | Fix |
| --- | --- | --- |
| `must-campus-role-access` campus badge | Page stopped calling `getStudentCurrentCampusLabel` to avoid a duplicate campus round trip; label now comes from `loadStudentCompleteRecord` → `student.current_campus_id` | Updated assertion to require `record.currentCampusLabel` + workspace `current_campus_id` path; kept transfer-display `current_campus_id` reader contract |
| `performance.instant-ux` NotificationBell Suspense | Bell became client-after-paint (non-blocking); Suspense wrapper removed as no longer meaningful | Assert client `useEffect` fetch to `/api/notifications` and shell does not await notification data |
| `performance.whole-app-speed` shell streams bell | Same as above | Same behavioral contract + API still uses `listOwnNotificationsPaginated` |

Local re-run: **33/33 passed** (3 former failures + academic-campus-setup).

## 2. Admin Class Teacher / Mentor

- Reuses Prod RPCs/tables only (no new migration).
- Section CT assign/reassign + student list in panel.
- Houses create/manage; Mentors assign; house allocate 1..n via `assign_student_academic_house`.
- Add House / Assign Mentor subnav actions retained.
- Faculty Assignments load fix retained.

## 3. Faculty visibility

- `/academics/faculty/class-students` — CT sections + enrolled students + profile view.
- `/academics/faculty/mentees` — mentor houses + allocated students + profile view.
- Dual responsibility supported via independent roster loaders + dashboard cards.

## 4. Security

- Profile view gated by `assertFacultyStudentAccess` (subject map OR active CT section OR active mentor house).
- Mentorship does not grant marks edit, documents, or attendance management.
- Campus filters remain on Admin house/CT roster helpers (`current_campus_id` / house campus).
- Authenticated QA cross-campus / REAL-TEST browser denial: **NOT RUN** — no local QA credentials (`.env` / `.env.local` absent). Do not claim runtime success.

## 5. Performance sample (local unit suite for affected contracts)

| Sample | Duration |
| --- | --- |
| Cold vitest (4 files / 33 tests) | 17693 ms |
| Warm vitest (same) | 9160 ms |

Shell notification contract: unread count loads client-side after paint (does not block DashboardShell RSC).

## 6. Database migration required

**NO**

## 7. QA browser smoke

**BLOCKED_LOCAL** — authenticated browser against `wfjfqrhrvfxhtehipnwv` unavailable in this worktree (no Supabase/session secrets). Operator should confirm Admin allocate + Faculty rosters in one smoke after CI green.

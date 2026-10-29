# Track A — PR #261 production acceptance

Worktree: `E:\ISSM-post261-stability`  
Branch: `feature/post261-stability` @ `f867a6731d7097b3978f274277ea8fb532d18158`  
Baseline: `origin/main` = same SHA  
Evidence date: 2026-10-29  
Operator constraints: no production SQL, no 2612/3112 reapply, no password reset, no merge/deploy/push, no automated browser, no production attendance mutation.

---

## 1. PR261 delivery verification

| Check | Status | Evidence |
|---|---|---|
| PR #261 merged into `main` | **PASS** | Local merge commit `d608f1ef218b0539ae9173021d50f7f692bd2119` — message `Merge pull request #261 from aj-academy/feature/academics-attendance-e5` (GitHub committer, 2026-10-29). `git merge-base --is-ancestor d608f1e origin/main` → exit 0. Remote tip `origin/main` = `f867a67` is a descendant (10 commits after the merge). |
| Public GitHub API / `gh pr view` | **BLOCKED** | Repo private; `gh` unauthenticated (`GH_TOKEN` absent). Local git objects remain authoritative. |
| Production app deploy corresponds to merged `main` | **BLOCKED** (policy PASS) | `docs/VERCEL_ENVIRONMENTS.md`: production branch = `main`. This workstation has no Vercel CLI/token and no live deployment SHA probe. Cannot assert the currently serving Vercel build equals `f867a67` without owner Vercel dashboard confirmation. |
| E5 migration aliases documented | **PASS** | `docs/PRODUCTION_MIGRATION_EQUIVALENCE_20261026120000.md` (`20261026120000` ↔ ledger `20261029052832`), `docs/PRODUCTION_MIGRATION_EQUIVALENCE_20261031120000.md` (`20261031120000` ↔ ledger `20261029054456`), rolled into `docs/PRODUCTION_MIGRATION_EQUIVALENCE_20261030.md`. Guards in `scripts/lib/refuse-production-blocked-migrations.mjs` block both versions on production project `ulfpefapjpglqrqbmgxp`. Node guard suite: **19/19 PASS**. |
| Production app uses correct Supabase project | **BLOCKED** (documented PASS) | Canonical production ref documented as `ulfpefapjpglqrqbmgxp` in equivalence docs and production identity guards. This worktree has no `.env.local` / no `NEXT_PUBLIC_SUPABASE_URL`, so live Vercel env was not read. Owner must confirm Production `NEXT_PUBLIC_SUPABASE_URL` host is `ulfpefapjpglqrqbmgxp.supabase.co`. |

**Do not re-execute** migrations `20261026120000` or `20261031120000` against production. Alias documentation is the release rule.

---

## 2. Acceptance matrix (12 items)

Legend: **PASS** = evidenced here; **FAIL** = evidenced defect; **BLOCKED** = safe path unavailable on this workstation; **NOT_TESTED** = deliberately deferred / out of safe reach.

| # | Item | Status | Evidence / notes |
|---|---|---|---|
| 1 | Class Teacher assigned sections | **PASS** (unit/contract) / **BLOCKED** (live UI) | `listFacultyTwiceDailySummaries` loads ACTIVE `section_class_teacher_assignments` for `auth` user + institution, filters with `classTeacherAssignmentAuthorizesDate`, exposes `accessSource: "CLASS_TEACHER"`. Covered by `attendance.class-teacher-access.test.ts` (7) + marking UI contracts. Live section list not probed (no app env / no browser). |
| 2 | Morning Attendance visibility | **PASS** (unit/contract) / **BLOCKED** (live UI) | Faculty landing tabs `MORNING`; schema `openTwiceDailySessionSchema` + CT open path. Slot defaults in `TWICE_DAILY_SLOT_DEFAULTS`. Live mark not run. |
| 3 | Afternoon Attendance visibility | **PASS** (unit/contract) / **BLOCKED** (live UI) | Same path with `AFTERNOON`. Distinct slots enforced by unique session key (QA SQL scenario `SEPARATE_SESSIONS`; not executed here). |
| 4 | Conducted/submitted counters | **PASS** | `foldFacultyAttendanceSummaryRows` counts CT `TWICE_DAILY` + subject `PERIOD_WISE`; `getFacultyOwnAttendanceSummary` loads both via `twiceDailyPromise` / period query. `attendance.faculty-summary.test.ts` **3/3 PASS**. |
| 5 | Submitted attendance locking | **PASS** (contract) / **BLOCKED** (live) | Foundation migration `ATTENDANCE_SESSION_LOCKED`; entries service refuses non-DRAFT edits; UI `readOnly` when `SUBMITTED`/`LOCKED`. `attendance.foundation.security.test.ts` ATT-FOUND-13 **PASS**. No production submit performed. |
| 6 | Admin oversight | **PASS** (route/authz contract) / **BLOCKED** (live UI) | `/academics/admin/attendance` guarded via `requireAcademicRole(["SUPER_ADMIN"])`; `MODULE_ADMIN` for ACADEMICS satisfies that requirement (`modules.ts`). Oversight list uses institution-scoped session reads. Live admin login not available here. |
| 7 | Correction approval and audit | **PASS** (unit/contract) / **BLOCKED** (live) | `requireAttendanceCorrectionReviewer` = coordinator or academic admin; faculty cannot approve; self-approve denied; `writeAuditLog` on request/approve/reject. `attendance.correction.ui.test.ts` **11/11**, foundation security ATT-FOUND-14/15/16 **PASS**. |
| 8 | Student Morning/Afternoon history | **PASS** | `keepStudentAttendanceHistoryRow` / `studentHistoryStatus` / `foldStudentDailyPresence` hide other students’ conducted marks and invent no mark on non-conducted sessions. `student-workflow-regressions.test.ts` history assertions **PASS**. Live student page **BLOCKED**. |
| 9 | Coordinator scope | **PASS** (contract) / **BLOCKED** (live) | Authz uses `assertCoordinatorAcademicScope`; RLS helpers require `coordinator_has_scope(...)`. Foundation security ATT-FOUND-12 **PASS**. Live coordinator login **BLOCKED**. |
| 10 | Subject Faculty `PERIOD_WISE` compatibility | **PASS** (unit/contract) / **BLOCKED** (live) | Period open requires `facultyAssignmentId`; CT mode helper `classTeacherCanAuthorizeMode("PERIOD_WISE") === false`; migration keeps PERIOD_WISE on `faculty_has_assignment`. Class-teacher + faculty-summary tests **PASS**. |
| 11 | Unrelated Faculty denial | **PASS** (contract) / **BLOCKED** (live RLS) | `assertAttendanceSectionScope` / `assertFacultyAssignmentAccess` / CT ownership checks; QA script scenario `UNAUTHORIZED_FACULTY` (not executed). No authenticated probe on this workstation. |
| 12 | Institution/campus isolation | **PASS** (contract) / **BLOCKED** (live) | Session/summary queries filter `institution_id = actor.user.institution_id`; student entry SELECT own-profile RLS. Cross-institution live contrast **BLOCKED** (no contrast credentials; production writes forbidden). |

### Aggregate unit evidence (this worktree)

| Suite | Result |
|---|---|
| Track A required attendance unit set (5 files) | **45/45 PASS** |
| Correction / policy extras (3 files) | **23/23 PASS** |
| Student history + reports + export security (3 files) | **39/39 PASS** |
| SQL writer / blocked-migration guards | **19/19 PASS** |
| `npm run typecheck` | **PASS** |
| `npm run build` | **PASS** (Next.js 16.3.5) |

### Confirmed critical code defects

**None.** No Track A-owned file changes were required or made.

---

## 3. Owner-operated UI acceptance (manual)

Do **not** mutate real production student attendance beyond read-only observation unless using a dedicated QA project (`wfjfqrhrvfxhtehipnwv`). Prefer QA app start from `scripts/qa/attendance-e5/pr261-e5-qa-app-isolation.env.example`.

Production hostname = value of Vercel Production `NEXT_PUBLIC_APP_URL` (confirm in dashboard).

| # | Role | URL | Action | Expected |
|---|---|---|---|---|
| 1 | Faculty with ACTIVE class-teacher assignment | `/faculty/attendance?mode=morning` | Open Morning tab for today’s civil date | Assigned CT section(s) listed with Class Teacher label; no foreign sections |
| 2 | Same | Morning → Mark / open session | Open assigned section | Draft workspace loads roster for that section/date |
| 3 | Same | `/faculty/attendance?mode=afternoon` | Open Afternoon | Independent afternoon row/session for same section/date |
| 4 | Same | Landing summary cards | Observe conducted / submitted / draft | Counts include CT morning/afternoon sessions (not zero solely because subject_id is null) |
| 5 | Same | Submit a **QA-only** draft | After submit, reopen | Marks read-only; edit requires correction flow |
| 6 | Academic Admin (`MODULE_ADMIN` / Academics) | `/academics/admin/attendance` | Open Ops / oversight for date | Sees institution sessions in scope; no cross-institution rows |
| 7 | Faculty Coordinator | `/coordinator/attendance` | Corrections queue: approve/reject (QA) | Faculty cannot approve; coordinator/admin can; audit trail written |
| 8 | Student | `/student/attendance` | View history + daily presence | Own Morning/Afternoon statuses only; non-conducted rows show no invented present/absent |
| 9 | Coordinator (out-of-scope programme) | `/coordinator/attendance` | Attempt foreign programme section | Denied / empty — no out-of-scope rows |
| 10 | Subject Faculty (timetable assignment) | `/faculty/attendance?mode=period` | Open period class | PERIOD_WISE mark works; academic % still PERIOD_WISE-only |
| 11 | Unrelated Faculty | `/faculty/attendance` | Attempt another faculty’s CT section/session URL | Forbidden / not listed |
| 12 | Cross-institution contrast user | Any attendance route | Observe | Other institution sessions hidden |

Optional QA SQL (owner-operated, **QA project only**, rolls back): `scripts/qa/attendance-e5/pr261-e5-qa-functional-acceptance.sql`. Do not run against `ulfpefapjpglqrqbmgxp`.

---

## 4. Release blockers vs accepted limitations

### Release blockers (must clear before calling production acceptance complete)

1. **Live Vercel production deploy SHA** still unproven on this workstation — owner confirms Production deployment includes merge `d608f1e` / tip at or after `f867a67`.
2. **Live Production Supabase URL** still unproven here — owner confirms `NEXT_PUBLIC_SUPABASE_URL` → `ulfpefapjpglqrqbmgxp`.
3. **Owner UI matrix rows 1–12** still **BLOCKED** for live observation — complete the table above (prefer QA; production read-only where possible).

### Accepted limitations (not Track A release blockers)

- No automated browser acceptance on this workstation (explicit mission constraint).
- No production SQL execution / no 2612–3112 reapply (aliases + guards already recorded).
- `docs/DEPLOYMENT_ARCHITECTURE.md` still describes an older “shared development Supabase” story; Track A treats the PR #261 equivalence docs + production guards as the attendance release source of truth.
- Mobile shell / PWA / presentation defects owned by Track B.
- GitHub/`gh` API unavailable without auth — local merge commit is sufficient for merge proof.

---

## 5. Security snapshot

| Control | Status |
|---|---|
| CT cannot authorize `PERIOD_WISE` (`classTeacherCanAuthorizeMode`) | **PASS** (unit) |
| Correction review denied to plain Faculty | **PASS** (unit/contract) |
| Student history cannot show another student’s conducted mark | **PASS** (unit) |
| Academic % remains PERIOD_WISE + CONDUCTED | **PASS** (calculation + report tests) |
| Production blocked migration versions refuse re-apply | **PASS** (guard tests) |
| Live RLS unauthorized / cross-institution probes | **BLOCKED** |

---

## 6. Code changes

None. Working tree code matches baseline `f867a67` aside from this handover document and `docs/pre-handover/TRACK_ASSIGNMENT.md`.

---

## 7. Next action

1. Owner: confirm Vercel Production deployment commit ≥ `d608f1e` and Supabase URL host `ulfpefapjpglqrqbmgxp`.  
2. Owner: run the UI matrix (prefer QA isolation env) and paste results into a follow-up note.  
3. If a live FAIL appears on items 1–12, open a minimal Track A hotfix with a failing unit test first — do not broaden scope.

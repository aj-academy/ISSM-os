# ISSM COLLEGE OS — MODULE FEATURE MATRIX

> Status = **implemented capability**, not mere route existence.  
> Values: **COMPLETE** · **PARTIAL** · **SHELL** · **NOT STARTED**  
> Branch: **`main` @ `f9c591e`**

---

## GLOBAL SUPER ADMIN

| Feature | Status | Notes |
|---|---|---|
| Login | COMPLETE | `/super-admin/login` |
| Dashboard hub | PARTIAL | Cards / links; no live KPIs |
| Users directory | COMPLETE | Read-only list |
| Modules list | PARTIAL | Static `OS_MODULES` |
| Roles list | PARTIAL | Static codes |
| Module access UI | SHELL | |
| Admin assignment UI | SHELL | Data in `user_module_roles` |
| Permissions editor | SHELL | Catalogue exists in DB/docs |
| Audit viewer | SHELL | `audit_logs` written by services |
| Settings UI | SHELL | |

---

## ACADEMICS

| Feature | Status | Notes |
|---|---|---|
| Module login + role picker | COMPLETE | Phase 8G/8H pattern |
| Canonical `/academics/admin/**` | COMPLETE | Legacy `/academics-admin` redirect-only |
| Admin dashboard (cleaned) | COMPLETE | Compact metrics + latest + today’s classes |
| Academic masters (all 7) | COMPLETE | |
| Students + import + detail | COMPLETE | |
| Faculty + import + detail | COMPLETE | |
| Enrolments / mappings / pending | COMPLETE | |
| Coordinator scopes | COMPLETE | |
| Timetable draft/publish/conflicts/exceptions | COMPLETE | |
| In-app notifications (all roles) | COMPLETE | |
| Delivery monitor | COMPLETE | |
| Email policy UI | PARTIAL | Sends disabled by default (DEC-08) |
| Coordinator / Faculty / Student workspaces | COMPLETE | |
| Academic attendance | NOT STARTED | Reserved `academics.attendance.*` only |
| Assessments / marks (academic) | NOT STARTED | |
| Documents | NOT STARTED | |

---

## ADMISSIONS

| Feature | Status | Notes |
|---|---|---|
| Module login (Admin / Officer) | COMPLETE | |
| Admin page | SHELL | Links only |
| Operational dashboard | PARTIAL | Live application counts; no advanced analytics |
| Team Access | COMPLETE | Memberships |
| Admissions Setup (cycles / intakes / offerings) | COMPLETE | Phase 2B |
| Applicants + Applications CRM (Phase 3A) | COMPLETE | Draft / Submitted / Cancelled |
| Leads / Enquiry CRM (Phase 3B) | COMPLETE | Follow-ups + conversion |
| Documents + Verification (Phase 4) | COMPLETE | Private storage + checklist |
| Eligibility + MET/Assessment (Phase 5) | COMPLETE | Human final eligibility; score-derived PASS/FAIL |
| Interview Management (Phase 6) | COMPLETE | Rounds, scorecards, panel evals, recommendation |
| Selection + Offers (Phase 7) | COMPLETE | Human selection; offer lifecycle + durable letter |
| Admission confirmation (Phase 8) | COMPLETE | ISSM-ADMNO; gates; no student creation |
| Student creation / handover (Phase 9) | COMPLETE | Email/mobile identity; users + student_profiles + enrolments; offering→batch/semester/section mapping |
| Post-handover cancellation | COMPLETE | Soft-cancel + CLOSE ACTIVE enrolment; preserve user/student/handover; no deletes |
| Auth provisioning hardening | COMPLETE | Resumable handover; idempotent invite; orphan Auth recovery; Retry UI |

---

## PLACEMENTS

### Phases 1–5

| Feature | Status | Notes |
|---|---|---|
| Phase 8H login (Head / Coordinator / Student) | COMPLETE | |
| Placement Head / Coordinator hubs | COMPLETE | |
| Companies (Phase 1) | COMPLETE | |
| Drives + lifecycle (Phase 2) | COMPLETE | |
| Eligibility rules + snapshots (Phase 3) | COMPLETE | OPEN requires eligibility |
| Student my-drives + registrations (Phase 4) | COMPLETE | |
| Staff drive attendance (Phase 5) | COMPLETE | Placement-only; ≠ academic attendance |

### Phase 6 — Assessments & Results

| Feature | Status | Notes |
|---|---|---|
| Assessment workspace per drive | PARTIAL | Create, lifecycle, participants, results, CSV; **no draft-edit UI** |
| Tables + RPCs | COMPLETE | See CURRENT_SYSTEM_STATUS DB section |
| Coordinator manage (non-publish) | COMPLETE | |
| Head publish results | COMPLETE | `is_placements_admin()` |
| Student my-assessments | COMPLETE | Published outcomes only |
| Offers / shortlisting / online exams | NOT STARTED | Explicit Phase 7+ exclusion |
| Demo seed (`DEMO_*`) | COMPLETE | Idempotent DEV script |

---

## SHARED INFRASTRUCTURE

| Feature | Status | Notes |
|---|---|---|
| Supabase Auth | COMPLETE | |
| Module gateway | COMPLETE | |
| Module access enforcement | COMPLETE | |
| Role + scope model | COMPLETE | |
| Permission catalogue | PARTIAL | Seeded; role gates primary |
| Notifications engine (in-app) | COMPLETE | |
| Email worker pipeline | PARTIAL | Code present; events off |
| IssmAppShell chrome | COMPLETE | Inter, `#ef3b2c`, 258px sidebar |
| Dev identities | COMPLETE | Gitignored passwords |

---

## ROLL-UP (feature rows)

| Status | Approx. count |
|---|---|
| COMPLETE | ~42 |
| PARTIAL | ~12 |
| SHELL | ~8 |
| NOT STARTED | ~10 |

---

## ATTENDANCE CLARIFICATION

| Kind | Status |
|---|---|
| Academic attendance | NOT STARTED |
| Placement drive attendance | COMPLETE |
| Placement assessment results | COMPLETE (publish gate on Head) |

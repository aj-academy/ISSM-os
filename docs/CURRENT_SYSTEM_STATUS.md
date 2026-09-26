# ISSM COLLEGE OS — CURRENT SYSTEM STATUS

> Permanent current-state snapshot for **`main` @ `f9c591e`**.
> Fresh audit — not restored from stash. Documentation-only deliverable.

---

## 1. Git state

| Item | Value |
|---|---|
| Branch | `main` |
| HEAD | `f9c591e` — Merge PR #10 (`feature/phase-8h-placement-login-alignment`) |
| Tracking | `main...origin/main` (clean) |
| Notable ancestors | Phase 6 assessments (`a06a535`), Academic Admin route fix (`2f62099`), Phase 8H + P-DEMO (`16da118`) |

---

## 2. Authorization hierarchy

```
CENTRAL SUPABASE AUTH
  → users (status)
  → user_module_access
  → roles / user_roles / user_module_roles
  → user_role_scopes
  → permissions / role_permissions (catalogue)
  → server guards + RLS
```

### Global role
- `GLOBAL_SUPER_ADMIN`

### Module / operational roles (selected)
- `MODULE_ADMIN` (per module; Placement display = Placement Head)
- `SUPER_ADMIN` (legacy elevated; still accepted in some guards)
- `FACULTY_COORDINATOR`, `FACULTY`, `STUDENT`
- `PLACEMENT_COORDINATOR`
- `ADMISSIONS_ADMIN` (+ other admissions membership codes as seeded)

### Permission namespaces
- `global.*` · `academics.*` (incl. reserved attendance) · `admissions.*` · `placements.*`

Login `requestedRole` is UX routing only — never authorization.

### Placement operator vs admin
- **Operator** (`is_placement_operator`): Head + Coordinator — manage companies/drives/eligibility/registrations/attendance/assessments
- **Admin** (`is_placements_admin`): Head — **publish** assessment results

---

## 3. Database map

### SHARED
`institutions`, `users`, `roles`, `user_roles`, `user_role_scopes`, `user_module_access`, `user_module_roles`, `modules`, `permissions`, `role_permissions`, `app_settings`, `audit_logs`, `notification_events`, `notifications`, `email_deliveries`, `notification_operations`

### ACADEMICS
`programmes`, `academic_years`, `batches`, `semesters`, `sections`, `subjects`, `specializations`, `student_profiles`, `faculty_profiles`, `import_jobs`, `import_job_rows`, `student_academic_enrolments`, `faculty_assignments`, `timetable_entries`, `timetable_exceptions`
*(No academic attendance / marks tables.)*

### ADMISSIONS
`admissions_staff_memberships`, `admission_cycles`, `admission_intakes`, `admission_program_offerings`, `admission_applicants` (+ optional `user_id`), `admission_applications`, `admission_application_number_counters`, `admission_leads`, `admission_lead_followups`, `admission_lead_number_counters`, `admission_document_types`, `admission_document_requirements`, `admission_application_documents`, `admission_document_verification_events`, `admission_eligibility_rules`, `admission_eligibility_reviews`, `admission_eligibility_rule_results`, `admission_eligibility_events`, `admission_assessment_definitions`, `admission_program_assessments`, `admission_assessment_attempts`, `admission_interview_*` (Phase 6), `admission_selection_*` / `admission_offers` (Phase 7), `admission_confirmations`, `admission_confirmation_events`, `admission_number_counters` (Phase 8), `admission_offering_academic_mappings`, `admission_student_handovers`, `admission_student_handover_events` (Phase 9)

**Phase progress:** Phase 1 COMPLETE · Phase 2A COMPLETE · Phase 2B COMPLETE · Phase 3A COMPLETE · Phase 3B COMPLETE · Phase 4 COMPLETE · Phase 5 COMPLETE · Phase 6 COMPLETE · Phase 7 COMPLETE · Phase 8 COMPLETE · Phase 9 COMPLETE · Post-handover cancellation COMPLETE · Auth provisioning hardening COMPLETE

```
Lead → Applicant → Application → Documents → Eligibility → Assessment → Interview
  → Selection → Offer → Confirmation (ISSM-ADMNO)
  → Student Handover (resumable)
       ├─ PENDING handover row (attempt_count / resolved_user_id)
       ├─ Auth invite (idempotent; reuse existing Auth/public users)
       ├─ users (provision / link)
       ├─ student_profiles (ISSM-REG from ADMNO)
       └─ student_academic_enrolments
            (via admission_offering_academic_mappings → batches / semesters / sections)
  → NEEDS_RETRY recovery when Auth succeeds but finalize fails (no second invite)
  → Post-handover cancel (optional): confirmation CANCELLED + enrolment ACTIVE→CLOSED
       (users / student_profiles / handover / history preserved; no DELETEs)
```

No `admissions_students` / `academic_students` / `placement_students` tables. Handover does **not** create Placement records. Private bucket: `admission-documents`. Interview recommendation ≠ selection ≠ offer acceptance ≠ admission confirmation ≠ student. Confirmation allocates `ISSM-ADMNO-{YYYY}-{seq}`; handover derives `ISSM-REG-{YYYY}-{seq}`. Post-handover cancellation closes ACTIVE enrolments (existing Academics status `CLOSED`); Placement eligibility already requires ACTIVE enrolment (`NO_ACTIVE_ENROLMENT`). Auth invite remains outside the DB finalize transaction; incomplete handovers resume via `resolved_user_id` + Retry.

### PLACEMENTS (Phases 1–6)
| Table | Purpose |
|---|---|
| `placement_companies` | Company master |
| `placement_drives` | Drive + lifecycle |
| `placement_eligibility_rules` | Immutable rule versions |
| `placement_eligibility_generations` | Evaluation runs |
| `placement_eligibility_snapshots` | Per-student eligibility |
| `placement_registrations` | REGISTERED / NOT_INTERESTED |
| `placement_drive_attendance` | Drive-day PRESENT/ABSENT |
| `placement_assessments` | Assessment rounds (Phase 6) |
| `placement_assessment_participants` | Roster (REGISTERED \| PRESENT) |
| `placement_assessment_results` | Scores / outcomes |

**Phase 6 RPCs:** `create_placement_assessment`, `update_placement_assessment_draft`, `transition_placement_assessment`, `generate_placement_assessment_participants`, `upsert_placement_assessment_result`

---

## 4. Login map

| Module | Label | Code | Target |
|---|---|---|---|
| Academics | Admin | MODULE_ADMIN | `/academics/admin` |
| Academics | Faculty Coordinator | FACULTY_COORDINATOR | `/academics/coordinator` |
| Academics | Faculty | FACULTY | `/academics/faculty` |
| Academics | Student | STUDENT | `/academics/student` |
| Admissions | Admin | MODULE_ADMIN | `/admissions/admin` |
| Admissions | Admissions Officer | ADMISSIONS_ADMIN | `/admissions/dashboard` |
| Placements | Placement Head | MODULE_ADMIN | `/placements/admin` |
| Placements | Placement Coordinator | PLACEMENT_COORDINATOR | `/placements/coordinator` |
| Placements | Student | STUDENT | `/placements/my-drives` |
| Global | — | GLOBAL_SUPER_ADMIN | `/super-admin/dashboard` |

---

## 5. Navigation map (sidebar order)

### GLOBAL SUPER ADMIN
1. Dashboard 2. Users 3. Modules 4. Module Access 5. Admins 6. Roles 7. Permissions 8. Audit 9. Settings

### ACADEMICS ADMIN
1. Dashboard 2. Academic Masters 3. Students 4. Faculty 5. Mappings 6. Pending Mappings 7. Scopes 8. Timetable 9. Notifications 10. Delivery 11. Email 12. Companies *(→ Placements)* 13. Drives *(→ Placements)*

### FACULTY COORDINATOR
1. Dashboard 2. Students 3. Faculty Mappings 4. Enrolments 5. Timetable 6. Notifications

### FACULTY
1. My Dashboard 2. My Classes 3. My Timetable 4. My Profile 5. Notifications

### STUDENT (Academics)
1. Home 2. Timetable 3. Profile 4. Notifications

### ADMISSIONS ADMIN
1. Admin 2. Dashboard 3. Leads 4. Applications 5. Interviews 6. Offers 7. Confirmed 8. Team Access 9. Admissions Setup

### ADMISSIONS OFFICER / STAFF
1. Dashboard 2. Leads 3. Applications 4. Interviews 5. Offers 6. Confirmed
*(Setup visible for Admissions Admin / Manager memberships.)*

### PLACEMENT HEAD
1. Placement Head 2. Dashboard 3. Companies 4. Drives
*(Assessments via drive child link, not top nav.)*

### PLACEMENT COORDINATOR
1. Coordinator 2. Dashboard 3. Companies 4. Drives

### PLACEMENT STUDENT
1. Dashboard 2. My drives 3. My assessments

---

## 6. UI architecture (confirmed)

| Rule | Implementation |
|---|---|
| Font | Inter |
| Brand | `#ef3b2c` / `--issm-brand` |
| Sidebar | 258px |
| Scrollbars | Hidden (`scrollbar-hidden`) |
| Shells | `IssmAppShell` / `DashboardShell` / GSA page shell |
| Academic Admin | Compact dashboard after cleanup; Sign out in sidebar |

---

## 7. Demo data

| Item | Detail |
|---|---|
| Script | `scripts/seed-placement-demo-data.mjs` (`npm run placements:demo-seed`) |
| Scope | `DEMO_*` Placement masters only |
| Safety | DEV project gate / `ISSM_ALLOW_DEV_PROVISION` |
| Idempotent | Designed for safe re-run |
| Passwords | Never printed |

Doc: `docs/PLACEMENT_MANAGER_DEMO.md`

---

## 8. Development identities (emails only)

| Email | Module | Role | Purpose |
|---|---|---|---|
| `gsa-ui@issm.test` | Global | GLOBAL_SUPER_ADMIN | Platform console |
| `academics-admin-ui@issm.test` | ACADEMICS | MODULE_ADMIN | Academic Admin |
| `academics-coordinator-ui@issm.test` | ACADEMICS | FACULTY_COORDINATOR | Coordinator |
| `academics-faculty-ui@issm.test` | ACADEMICS | FACULTY | Faculty |
| `academics-student-ui@issm.test` | ACADEMICS | STUDENT | Student |
| `admissions-admin-ui@issm.test` | ADMISSIONS | MODULE_ADMIN | Admissions Admin |
| `admissions-officer-ui@issm.test` | ADMISSIONS | ADMISSIONS_ADMIN | Officer |
| `placements-admin-ui@issm.test` | PLACEMENTS | MODULE_ADMIN | Placement Head |
| `placements-coordinator-ui@issm.test` | PLACEMENTS | PLACEMENT_COORDINATOR | Coordinator |
| `placements-student-ui@issm.test` | PLACEMENTS | STUDENT | Placement student |

Source: `docs/DEVELOPMENT_IDENTITIES.md`. **No passwords in this audit.**

---

## 9. Known issues / technical debt

1. GSA console mostly shells (except Users + static lists + hub).
2. Admissions Phase 9 student handover is live (users + student_profiles + enrolments; no placement inserts). Post-handover cancellation closes ACTIVE enrolments without deleting identity. Auth provisioning is resumable (`NEEDS_RETRY` + `resolved_user_id`); do not delete Users to recover.
3. Academic Admin sidebar Companies/Drives still redirect to Placements; orphan mirror pages on disk.
4. Email sending intentionally disabled (`email.events` / DEC-08).
5. Academic attendance reserved-only.
6. Placement Phase 7+ offers/shortlisting not started.
7. Assessment draft-edit: service/action exist; UI not wired.
8. Placement Head/Coordinator hub copy may still under-emphasize assessments vs attendance.
9. Permission catalogue vs role-primary enforcement.
10. Coordinator/faculty/student rewrite + redirect dualism.
11. CSP deferred in `next.config.ts`.

---

## 10. Page-by-page status (condensed)

| MODULE | ROLE | AREA | STATUS |
|---|---|---|---|
| GSA | GLOBAL_SUPER_ADMIN | Users | FUNCTIONAL |
| GSA | GLOBAL_SUPER_ADMIN | Most console pages | SHELL / PARTIAL |
| ACADEMICS | MODULE_ADMIN | Masters → Timetable → Notify | FUNCTIONAL |
| ACADEMICS | MODULE_ADMIN | Email | PARTIAL |
| ACADEMICS | COORD / FAC / STU | Workspaces | FUNCTIONAL |
| ACADEMICS | * | Attendance | NOT STARTED |
| ADMISSIONS | MODULE_ADMIN | Team | FUNCTIONAL |
| ADMISSIONS | MODULE_ADMIN | Admin page | SHELL |
| ADMISSIONS | Active staff | Applications CRM (Phase 3A) | FUNCTIONAL |
| ADMISSIONS | Active staff | Leads CRM (Phase 3B) | FUNCTIONAL |
| ADMISSIONS | Active staff | Documents + verification (Phase 4) | FUNCTIONAL |
| ADMISSIONS | Active staff | Eligibility + assessment (Phase 5) | FUNCTIONAL |
| ADMISSIONS | Managers / schedulers / PANEL_MEMBER | Interviews (Phase 6) | FUNCTIONAL |
| ADMISSIONS | ADMISSIONS_ADMIN / MANAGER / MODULE_ADMIN | Selection + Offers (Phase 7) | FUNCTIONAL |
| ADMISSIONS | ADMISSIONS_ADMIN / MANAGER / MODULE_ADMIN | Admission confirmation (Phase 8) | FUNCTIONAL |
| ADMISSIONS | ADMISSIONS_ADMIN / MANAGER / MODULE_ADMIN | Student handover (Phase 9) | FUNCTIONAL |
| ADMISSIONS | ADMISSIONS_ADMIN / MANAGER / MODULE_ADMIN | Post-handover cancellation | FUNCTIONAL |
| ADMISSIONS | ADMISSIONS_ADMIN / MANAGER / MODULE_ADMIN | Auth provisioning retry / orphan recovery | FUNCTIONAL |
| PLACEMENTS | Head / Coord | Phases 1–5 | FUNCTIONAL |
| PLACEMENTS | Head / Coord | Phase 6 assessments | PARTIAL (draft edit gap) |
| PLACEMENTS | STUDENT | My drives + My assessments | FUNCTIONAL |
| PLACEMENTS | * | Offers | NOT STARTED |

Full route table: `docs/ROUTE_INVENTORY.md`.

---

## 11. Major services

| Area | `src/server/services/` |
|---|---|
| Academics | `academic-masters`, `student-management`, `faculty-management`, `academic-mapping`, `imports`, `timetable` |
| Notify / email | `notifications`, `email` |
| Dashboards | `dashboard` |
| Placement | `placement/*` including `assessments.ts` |
| Admissions | `admissions/*` |
| Global | `global-admin`, `user-provisioning` |

---

## 12. Audit deliverables

| Document | Path |
|---|---|
| Application map | `docs/APPLICATION_MAP.md` |
| Route inventory | `docs/ROUTE_INVENTORY.md` |
| Feature matrix | `docs/MODULE_FEATURE_MATRIX.md` |
| This status | `docs/CURRENT_SYSTEM_STATUS.md` |

**APPLICATION CODE:** read-only.
**DATABASE:** read-only.
**NO migrations · NO feature code · NO auth changes · NO commit · NO push.**

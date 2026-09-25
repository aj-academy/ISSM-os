# ISSM COLLEGE OS — APPLICATION MAP

> Current-state reference generated from **`main` @ `f9c591e`** only.  
> Reflects merged Placement Phases 1–6, Phase 8H login alignment, Academic Admin  
> canonical routes + dashboard cleanup, and current GSA / Admissions surfaces.  
> Not a roadmap.

```
ISSM COLLEGE OS
|
+-- GLOBAL SUPER ADMIN
|
+-- ACADEMICS
|
+-- ADMISSIONS
|
+-- PLACEMENTS
```

Active product modules (`OS_MODULES`): **ACADEMICS**, **ADMISSIONS**, **PLACEMENTS**.

---

## GLOBAL SUPER ADMIN

**Role:** `GLOBAL_SUPER_ADMIN`  
**Login:** `/super-admin/login` → `/super-admin/dashboard`  
**Shell:** `GlobalSuperAdminPageShell`

| Area | Route | Status | What exists on screen |
|---|---|---|---|
| Root | `/super-admin` | REDIRECT | → dashboard |
| Dashboard | `/super-admin/dashboard` | PARTIAL | Hub cards / deep links; no live KPIs |
| Users | `/super-admin/users` | FUNCTIONAL | Institution directory (name, email, status) |
| Modules | `/super-admin/modules` | PARTIAL | Static `OS_MODULES` labels |
| Roles | `/super-admin/roles` | PARTIAL | Static role code list |
| Module Access | `/super-admin/module-access` | SHELL | Grant UI reserved |
| Admins | `/super-admin/admins` | SHELL | Assignment UI reserved |
| Permissions | `/super-admin/permissions` | SHELL | Points at catalogue docs |
| Audit | `/super-admin/audit` | SHELL | Viewer reserved |
| Settings | `/super-admin/settings` | SHELL | No editable settings UI |

**Module switch:** via gateway `/` and per-module logins. GSA console is separate from Academics Admin.

**Delegated administration:** Module Admin / module access live in DB (`user_module_roles`, `user_module_access`); GSA management UIs are mostly shells.

---

## ACADEMICS

### Academic Admin (`MODULE_ADMIN` / elevated)

**Canonical routes:** `/academics/admin/**` (filesystem under `src/app/(protected)/academics/admin/`).  
**Legacy:** `/academics-admin/**` and `/academics/super-admin/**` → redirects only (no leftover folder).

**Sidebar order:**

1. Dashboard  
2. Academic Masters  
3. Students  
4. Faculty  
5. Mappings  
6. Pending Mappings  
7. Scopes  
8. Timetable  
9. Notifications  
10. Delivery  
11. Email  
12. Companies → **redirects** to `/placements/companies`  
13. Drives → **redirects** to `/placements/drives`

| Feature | Routes | Completeness |
|---|---|---|
| Dashboard | `/academics/admin` | FUNCTIONAL — compact structure metrics, latest records, today’s classes (post-cleanup) |
| Academic Masters | `/academics/admin/academic` | FUNCTIONAL — programmes, years, batches, semesters, sections, subjects, specializations |
| Students | list / import / `[id]` / `[id]/academic` | FUNCTIONAL |
| Faculty | list / import / `[id]` | FUNCTIONAL |
| Mappings / Pending / Scopes | respective routes | FUNCTIONAL |
| Timetable | `/academics/admin/timetable` | FUNCTIONAL — draft/publish, conflicts, exceptions |
| Notifications / Delivery | inbox + monitor | FUNCTIONAL |
| Email | `/academics/admin/email` | PARTIAL — policy UI; **sending off by default** |
| Placement mirrors under admin | `placement/**` pages on disk | REDIRECT at URL layer to Placements (no assessments mirror) |

**Academic attendance:** NOT STARTED — reserved permissions only (`academics.attendance.*`).

### Faculty Coordinator (`FACULTY_COORDINATOR`)

Canonical `/academics/coordinator/**` → rewrite → `/coordinator/**`.  
Sidebar: Dashboard · Students · Faculty Mappings · Enrolments · Timetable · Notifications.  
Scoped via `user_role_scopes`.

### Faculty (`FACULTY`)

Canonical `/academics/faculty/**`.  
Sidebar: My Dashboard · My Classes · My Timetable · My Profile · Notifications.

### Student (`STUDENT`) — Academics

Canonical `/academics/student/**`.  
Sidebar: Home · Timetable · Profile · Notifications.

---

## ADMISSIONS

| Route | Role | Status | Notes |
|---|---|---|---|
| `/admissions/login` | public | FUNCTIONAL | Admin / Admissions Officer picker |
| `/admissions` | module | REDIRECT | → dashboard |
| `/admissions/admin` | MODULE_ADMIN | SHELL | Links to dashboard + team |
| `/admissions/dashboard` | Admin + Officer | PARTIAL | Foundation + live application counts |
| `/admissions/team` | MODULE_ADMIN | FUNCTIONAL | Staff memberships |
| `/admissions/settings` | Admin / Manager | FUNCTIONAL | Cycles, intakes, offerings, documents, eligibility, assessments, interviews, academic handover mapping |
| `/admissions/leads` | Active Admissions staff | FUNCTIONAL | Phase 3B enquiry CRM |
| `/admissions/leads/[leadId]` | Active Admissions staff | FUNCTIONAL | Follow-ups + conversion |
| `/admissions/applications` | Active Admissions staff | FUNCTIONAL | Phase 3A CRM list + create flow |
| `/admissions/applications/[applicationId]` | Active Admissions staff | FUNCTIONAL | Detail through confirmation + student handover |
| `/admissions/interviews` | Active Admissions staff | FUNCTIONAL | Interview workspace; PANEL_MEMBER sees assigned only |
| `/admissions/interviews/[interviewId]` | Managers / assigned panel | FUNCTIONAL | Scorecard, panel evals, finalize recommendation |
| `/admissions/offers` | Active Admissions staff | FUNCTIONAL | Offer workspace (draft/issued/accepted/…) |
| `/admissions/offers/[offerId]` | Managers | FUNCTIONAL | Offer detail + lifecycle actions |
| `/admissions/offers/[offerId]/letter` | Managers | FUNCTIONAL | Durable printable offer letter (snapshot) |
| `/admissions/confirmed` | Active Admissions staff | FUNCTIONAL | Confirmed admissions + handover status filters |
| `/admissions/confirmed/[confirmationId]` | Active Admissions staff | FUNCTIONAL | Confirmation detail + student handover panel |
| `/admissions/confirmed/[confirmationId]/letter` | Active Admissions staff | FUNCTIONAL | Printable confirmation letter |
| `/admissions/applicants/[applicantId]` | Active Admissions staff | FUNCTIONAL | Applicant + applications |

**Not in this repo yet:** Fees, applicant portal.

**DB:** `admissions_staff_memberships`, `admission_cycles`, `admission_intakes`, `admission_program_offerings`, `admission_applicants` (+ `user_id`), `admission_applications`, `admission_application_number_counters`, `admission_leads`, `admission_lead_followups`, `admission_lead_number_counters`, `admission_document_types`, `admission_document_requirements`, `admission_application_documents`, `admission_document_verification_events`, `admission_eligibility_rules`, `admission_eligibility_reviews`, `admission_eligibility_rule_results`, `admission_eligibility_events`, `admission_assessment_definitions`, `admission_program_assessments`, `admission_assessment_attempts`, selection/offer tables (Phase 7), `admission_confirmations`, `admission_confirmation_events`, `admission_number_counters` (Phase 8), `admission_offering_academic_mappings`, `admission_student_handovers`, `admission_student_handover_events` (Phase 9).

**Storage:** private bucket `admission-documents` with short-lived signed URLs.

**Architecture:**
```
Lead → Applicant → Application → Documents → Eligibility → Assessment → Interview
  → Selection → Offer → Confirmation (ISSM-ADMNO)
  → Student Handover → users + student_profiles + student_academic_enrolments
       (mapping: admission_offering_academic_mappings → batches / semesters / sections)
```
Application lifecycle stays DRAFT/SUBMITTED/CANCELLED; operational progress is modular. Interview recommendation ≠ selection ≠ offer acceptance ≠ admission confirmation ≠ student. No `admissions_students` table. Handover does not create Placement records. Confirmation issues `ISSM-ADMNO`; register number is `ISSM-REG-*`.

---

## PLACEMENTS (Phases 1–6 + Phase 8H)

### Phase 8H login alignment

| Visible label | Code | Landing |
|---|---|---|
| Placement Head | `MODULE_ADMIN` | `/placements/admin` |
| Placement Coordinator | `PLACEMENT_COORDINATOR` | `/placements/coordinator` |
| Student | `STUDENT` | `/placements/my-drives` |

Operators share company/drive/eligibility/registration/attendance/assessment **management** via `requirePlacementOperator` / RLS `is_placement_operator()`.  
**Publish assessment results** requires Placement Head / placements admin (`is_placements_admin()`).

### Placement Head

**Sidebar:** Placement Head · Dashboard · Companies · Drives  

Hub + operational surfaces: companies, drives, and per-drive eligibility / registrations / attendance / **assessments**.

### Placement Coordinator

**Sidebar:** Coordinator · Dashboard · Companies · Drives  

Same operational surfaces except **cannot publish** assessment results.

### Placement Student

**Sidebar:** Dashboard · My drives · **My assessments**  

- My drives: REGISTERED / NOT_INTERESTED  
- My assessments: published outcomes (and awaited states); no unpublished scores

### End-to-end flow (implemented)

```
Company → Drive → Eligibility (snapshot required to OPEN)
  → Student registration → Drive attendance
  → Assessments (rounds) → Results draft → Publish (Head only)
```

### Not implemented (Phase 7+)

- Offers / shortlisting  
- Online exam engines  
- Final placement-outcome CRM beyond assessment publish  

---

## SHARED SYSTEMS

| System | Used by |
|---|---|
| Supabase Auth + `users` | All |
| `user_module_access` | Gateway |
| Roles / module roles / scopes | Authz |
| Permissions catalogue | Documented; role gates primary |
| Notifications + email tables | Academics UI primary; email events disabled |
| `student_profiles` / `faculty_profiles` | Academics + Placement eligibility |
| IssmAppShell / DashboardShell | Protected UIs |

---

## RELATED DOCS

- `docs/ROUTE_INVENTORY.md`  
- `docs/MODULE_FEATURE_MATRIX.md`  
- `docs/CURRENT_SYSTEM_STATUS.md`

# ISSM COLLEGE OS — ROUTE INVENTORY

> App Router inventory for **`main` @ `f9c591e`**.  
> STATUS: FUNCTIONAL · PARTIAL · SHELL · REDIRECT · DEPRECATED

**Source:** `src/app/**/page.tsx` + `next.config.ts` redirects/rewrites + route handlers.

---

## 1. Public / shared

| ROUTE | MODULE | PAGE | AUTH | PURPOSE | STATUS |
|---|---|---|---|---|---|
| `/` | GLOBAL | Module gateway | Public / session-aware | Enter Academics / Admissions / Placements | FUNCTIONAL |
| `/login` | GLOBAL | Legacy login | Public | Resolves module login via `next` | FUNCTIONAL |
| `/academics/login` | ACADEMICS | Academics login | Public | Role picker + sign-in | FUNCTIONAL |
| `/admissions/login` | ADMISSIONS | Admissions login | Public | Role picker + sign-in | FUNCTIONAL |
| `/placements/login` | PLACEMENTS | Placements login | Public | Role picker + sign-in | FUNCTIONAL |
| `/super-admin/login` | GSA | Super Admin login | Public | GSA sign-in | FUNCTIONAL |
| `/forgot-password` | GLOBAL | Forgot password | Public | Reset request | FUNCTIONAL |
| `/reset-password` | GLOBAL | Reset password | Public | Set new password | FUNCTIONAL |
| `/auth/callback` | GLOBAL | Auth callback | Route handler | Supabase code exchange | FUNCTIONAL |
| `/unauthorized` | GLOBAL | Unauthorized | Public | Generic access denied | FUNCTIONAL |
| `/modules/denied` | GLOBAL | Module denied | Authenticated | No module grant | FUNCTIONAL |
| `/api/health` | GLOBAL | Health | Public | Liveness | FUNCTIONAL |

Also present (internal): `/api/internal/email-worker`, `/api/internal/admissions-intake-worker`, `/api/internal/admissions-domain-event-worker`, `/api/internal/admissions-communication-worker` (all CRON_SECRET bearer, GET/POST, fail closed without the secret), `/api/webhooks/resend`, `/api/imports/[jobId]/errors`.

Admissions scheduler readiness: `vercel.json` does **not** register Vercel Cron (Hobby rejects sub-daily schedules). Use `.github/workflows/admissions-workers.yml` (or any external HTTPS cron) to call the workers with `Authorization: Bearer $CRON_SECRET`. Suggested cadence: domain-event worker every 1–5 minutes (plans / fires reminders, advances chunked lead imports, marks stale imports, enqueues communication jobs), communication worker every 1–5 minutes (delivers jobs), intake worker every 5–15 minutes. Until a schedule is configured and verified per environment, treat the scheduler as NOT LIVE: reminders, background import chunks beyond the first 100 rows, and queued communications will not progress on their own.

---

## 2. Global Super Admin

| ROUTE | PAGE | ROLES | STATUS |
|---|---|---|---|
| `/super-admin` | Root | GLOBAL_SUPER_ADMIN | REDIRECT → dashboard |
| `/super-admin/dashboard` | Dashboard | GLOBAL_SUPER_ADMIN | PARTIAL |
| `/super-admin/users` | Users | GLOBAL_SUPER_ADMIN | FUNCTIONAL |
| `/super-admin/modules` | Modules | GLOBAL_SUPER_ADMIN | PARTIAL |
| `/super-admin/roles` | Roles | GLOBAL_SUPER_ADMIN | PARTIAL |
| `/super-admin/module-access` | Module Access | GLOBAL_SUPER_ADMIN | SHELL |
| `/super-admin/admins` | Admins | GLOBAL_SUPER_ADMIN | SHELL |
| `/super-admin/permissions` | Permissions | GLOBAL_SUPER_ADMIN | SHELL |
| `/super-admin/audit` | Audit | GLOBAL_SUPER_ADMIN | SHELL |
| `/super-admin/settings` | Settings | GLOBAL_SUPER_ADMIN | SHELL |

---

## 3. Academics — Admin

| ROUTE | PAGE | ROLES | STATUS |
|---|---|---|---|
| `/academics` | Module root | Module access | PARTIAL |
| `/academics/dashboard` | Landing hub | Role-aware | FUNCTIONAL |
| `/academics/admin` | Academic Admin Dashboard | MODULE_ADMIN (+ elevated) | FUNCTIONAL |
| `/academics/admin/academic` | Academic Masters | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/students` | Students | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/students/import` | Student import | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/students/[id]` | Student detail | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/students/[id]/academic` | Academic history | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/faculty` | Faculty | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/faculty/import` | Faculty import | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/faculty/[id]` | Faculty detail | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/mappings` | Mappings | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/pending-mappings` | Pending mappings | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/scopes` | Scopes | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/timetable` | Timetable | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/notifications` | Notifications | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/delivery` | Delivery | MODULE_ADMIN | FUNCTIONAL |
| `/academics/admin/email` | Email settings | MODULE_ADMIN | PARTIAL |
| `/academics/admin/placement/companies` | (mirror) | — | REDIRECT → `/placements/companies` |
| `/academics/admin/placement/drives` | (mirror) | — | REDIRECT → `/placements/drives` |
| `/academics/admin/placement/drives/[driveId]/eligibility` | (mirror) | — | REDIRECT → placements |
| `/academics/admin/placement/drives/[driveId]/registrations` | (mirror) | — | REDIRECT → placements |
| `/academics/admin/placement/drives/[driveId]/attendance` | (mirror) | — | REDIRECT → placements |
| `/academics-admin/**` | Legacy | — | REDIRECT → `/academics/admin/**` |
| `/academics/super-admin/**` | Legacy | — | REDIRECT → `/academics/admin/**` |

---

## 4. Academics — Coordinator / Faculty / Student

Canonical URLs: `/academics/{coordinator|faculty|student}/**`.  
Filesystem: `/coordinator|faculty|student/**` via rewrite. Bare paths redirect into `/academics/...`.

### Coordinator — `FACULTY_COORDINATOR`

| ROUTE | PAGE | STATUS |
|---|---|---|
| `/academics/coordinator` | Dashboard | FUNCTIONAL |
| `/academics/coordinator/enrolments` | Students / enrolments | FUNCTIONAL |
| `/academics/coordinator/mappings` | Faculty mappings | FUNCTIONAL |
| `/academics/coordinator/timetable` | Timetable | FUNCTIONAL |
| `/academics/coordinator/notifications` | Inbox | FUNCTIONAL |
| `/academics/coordinator/students/[id]` | Student detail | FUNCTIONAL |

### Faculty — `FACULTY`

| ROUTE | PAGE | STATUS |
|---|---|---|
| `/academics/faculty` | Dashboard | FUNCTIONAL |
| `/academics/faculty/classes` | My classes | FUNCTIONAL |
| `/academics/faculty/classes/[assignmentId]` | Class detail | FUNCTIONAL |
| `/academics/faculty/timetable` | My timetable | FUNCTIONAL |
| `/academics/faculty/profile` | Profile | FUNCTIONAL |
| `/academics/faculty/notifications` | Inbox | FUNCTIONAL |

### Student — Academics `STUDENT`

| ROUTE | PAGE | STATUS |
|---|---|---|
| `/academics/student` | Home | FUNCTIONAL |
| `/academics/student/timetable` | Timetable | FUNCTIONAL |
| `/academics/student/profile` | Profile | FUNCTIONAL |
| `/academics/student/notifications` | Inbox | FUNCTIONAL |

---

## 5. Admissions

| ROUTE | PAGE | ROLES | STATUS |
|---|---|---|---|
| `/admissions` | Root | Module access | REDIRECT → dashboard |
| `/admissions/admin` | Admissions Admin | MODULE_ADMIN (+ elevated) | SHELL |
| `/admissions/dashboard` | Dashboard | MODULE_ADMIN / ADMISSIONS staff | PARTIAL |
| `/admissions/team` | Team Access | MODULE_ADMIN | FUNCTIONAL |
| `/admissions/settings` | Admissions Setup | Admin / Manager | FUNCTIONAL |
| `/admissions/leads` | Leads CRM | Active Admissions staff | FUNCTIONAL |
| `/admissions/leads/[leadId]` | Lead detail | Active Admissions staff | FUNCTIONAL |
| `/admissions/applications` | Applications CRM | Active Admissions staff | FUNCTIONAL |
| `/admissions/applications/[applicationId]` | Application detail | Active Admissions staff | FUNCTIONAL |
| `/admissions/applicants/[applicantId]` | Applicant detail | Active Admissions staff | FUNCTIONAL |

---

## 6. Placements (Phases 1–6)

| ROUTE | PAGE | ROLES | STATUS |
|---|---|---|---|
| `/placements` | Root | Module access | REDIRECT → dashboard |
| `/placements/admin` | Placement Head hub | MODULE_ADMIN (+ elevated) | FUNCTIONAL |
| `/placements/coordinator` | Coordinator hub | PLACEMENT_COORDINATOR | FUNCTIONAL |
| `/placements/dashboard` | Dashboard | Module members | FUNCTIONAL |
| `/placements/companies` | Companies | Placement operators | FUNCTIONAL |
| `/placements/drives` | Drives | Placement operators | FUNCTIONAL |
| `/placements/drives/[driveId]/eligibility` | Eligibility | Placement operators | FUNCTIONAL |
| `/placements/drives/[driveId]/registrations` | Registrations | Placement operators | FUNCTIONAL |
| `/placements/drives/[driveId]/attendance` | Drive attendance | Placement operators | FUNCTIONAL |
| `/placements/drives/[driveId]/assessments` | Assessments & results | Placement operators | PARTIAL (no draft-edit UI) |
| `/placements/my-drives` | My drives | STUDENT | FUNCTIONAL |
| `/placements/my-assessments` | My assessments | STUDENT | FUNCTIONAL |

**Placement operators** = `MODULE_ADMIN` | `PLACEMENT_COORDINATOR` | elevated GSA (via operator guards).  
**Publish results** = Placement Head / placements admin only.

---

## 7. Counts (`main` @ `f9c591e`)

| Category | Count |
|---|---|
| Unique `page.tsx` files under `src/app` | **73** |
| Public / shared pages + health + callback | ~12+ handlers |
| Protected application pages | ~61 |
| Placement assessment routes (new vs Phase 5) | `…/assessments`, `/placements/my-assessments` |

---

## 8. Compatibility redirects (`next.config.ts`)

| Source | Destination |
|---|---|
| `/super-admin` | `/super-admin/dashboard` |
| `/academics-admin/*` | `/academics/admin/*` |
| `/academics/super-admin/*` | `/academics/admin/*` |
| `/academics/admin/placement/companies*` | `/placements/companies*` |
| `/academics/admin/placement/drives*` | `/placements/drives*` |
| `/coordinator/*` | `/academics/coordinator/*` |
| `/faculty/*` | `/academics/faculty/*` |
| `/student/*` | `/academics/student/*` |

Rewrites: `/academics/coordinator|faculty|student/*` → filesystem `/coordinator|faculty|student/*`.

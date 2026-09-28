# Development identities

Development-only accounts for UI review and automated security tests.

**Passwords are never stored in Git.** Human-review credentials live only in
gitignored `.env.identities.local`. Runtime Supabase keys stay in `.env.local`.

## Namespaces

| Prefix | Purpose | Shared with developers? |
|---|---|---|
| `DEV_*` | Human UI / module developer review | Module admins yes; GSA owner-only |
| `SECURITY_E2E_*` | Automated A/B isolation tests | No |

## UI review identities (`DEV_*`)

| Email | Module | Role | Display / purpose |
|---|---|---|---|
| `gsa-ui@issm.test` | Global | `GLOBAL_SUPER_ADMIN` | Owner platform console |
| `academics-admin-ui@issm.test` | ACADEMICS | `MODULE_ADMIN` | Academic Admin UI |
| `academics-coordinator-ui@issm.test` | ACADEMICS | `FACULTY_COORDINATOR` | Coordinator UI |
| `academics-faculty-ui@issm.test` | ACADEMICS | `FACULTY` | Faculty UI |
| `academics-student-ui@issm.test` | ACADEMICS | `STUDENT` | Student UI |
| `admissions-admin-ui@issm.test` | ADMISSIONS | `MODULE_ADMIN` | Admissions Admin UI |
| `admissions-officer-ui@issm.test` | ADMISSIONS | `ADMISSIONS_ADMIN` | Admissions Officer (operational) |
| `admissions-manager-ui@issm.test` | ADMISSIONS | `ADMISSIONS_MANAGER` | Admissions Manager UAT |
| `admissions-counsellor-ui@issm.test` | ADMISSIONS | `COUNSELLOR` | Counsellor UAT |
| `admissions-reviewer-ui@issm.test` | ADMISSIONS | `APPLICATION_REVIEWER` | Application Reviewer UAT |
| `admissions-panel-ui@issm.test` | ADMISSIONS | `PANEL_MEMBER` | Interview Panel Member UAT |
| `placements-admin-ui@issm.test` | PLACEMENTS | `MODULE_ADMIN` | Placement Head (display) |
| `placements-coordinator-ui@issm.test` | PLACEMENTS | `PLACEMENT_COORDINATOR` | Placement Coordinator |
| `placements-student-ui@issm.test` | PLACEMENTS | `STUDENT` | Placement Student |

Env keys for Placement Head: `DEV_PLACEMENTS_HEAD_EMAIL` / `DEV_PLACEMENTS_HEAD_PASSWORD`
(replaces obsolete `DEV_PLACEMENTS_ADMIN_*` naming).

## Security automation (`SECURITY_E2E_*`)

| Email | Label | Purpose |
|---|---|---|
| `security-gsa@issm.test` | superAdmin | Privileged automation |
| `security-coordinator-a@issm.test` | coordinatorProgrammeA | Scope A |
| `security-coordinator-b@issm.test` | coordinatorProgrammeB | Scope B |
| `security-faculty-a@issm.test` | facultyA | Isolation A |
| `security-faculty-b@issm.test` | facultyB | Isolation B |
| `security-student-a@issm.test` | studentA | Isolation A |
| `security-student-b@issm.test` | studentB | Isolation B |
| `security-inactive-student@issm.test` | inactiveStudent | Inactive denial |

Do not rotate or delete `SECURITY_E2E_*` when refreshing human-review `DEV_*` passwords
unless tests require it.

## Provisioning

```bash
npm run identities:dry-run
CONFIRM_DEV_IDENTITY_RESET=true DRY_RUN=0 npm run identities:reset
PROVISION_HANDOFF=1 npm run identities:provision
```

Destructive reset requires `CONFIRM_DEV_IDENTITY_RESET=true` and targets the development Supabase project only.
One-time password handoff prints only in the local terminal when `PROVISION_HANDOFF=1`.

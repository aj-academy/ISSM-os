# Development identities

Development-only accounts for UI review and automated security tests.

**Passwords are never stored in Git.** They live only in local `.env.local` (gitignored).

## Namespaces

| Prefix | Purpose | Shared with developers? |
|---|---|---|
| `DEV_*` | Human UI / module developer review | Module admins yes; GSA owner-only |
| `SECURITY_E2E_*` | Automated A/B isolation tests | No |

## UI review identities (`DEV_*`)

| Email | Module | Role | Purpose |
|---|---|---|---|
| `gsa-ui@issm.test` | Global | `GLOBAL_SUPER_ADMIN` | Owner platform console |
| `academics-admin-ui@issm.test` | ACADEMICS | `MODULE_ADMIN` | Academic developer UI |
| `academics-coordinator-ui@issm.test` | ACADEMICS | `FACULTY_COORDINATOR` | Coordinator UI |
| `academics-faculty-ui@issm.test` | ACADEMICS | `FACULTY` | Faculty UI |
| `academics-student-ui@issm.test` | ACADEMICS | `STUDENT` | Student UI |
| `admissions-admin-ui@issm.test` | ADMISSIONS | `MODULE_ADMIN` | Admissions developer UI |
| `admissions-officer-ui@issm.test` | ADMISSIONS | `ADMISSIONS_ADMIN` (staff) | Operational Admissions role |
| `placements-admin-ui@issm.test` | PLACEMENTS | `MODULE_ADMIN` | Placements developer UI |

No Placement officer identity — no approved Placement officer role beyond Admin/Student.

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

## Provisioning

```bash
npm run identities:dry-run
CONFIRM_DEV_IDENTITY_RESET=true DRY_RUN=0 npm run identities:reset
PROVISION_HANDOFF=1 npm run identities:provision
```

Destructive reset requires `CONFIRM_DEV_IDENTITY_RESET=true` and targets the development Supabase project only.

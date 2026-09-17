# Test identities

Development-only security automation identities (`SECURITY_E2E_*`). Do not use real student information.

UI developer identities use the separate `DEV_*` namespace — see [DEVELOPMENT_IDENTITIES.md](./DEVELOPMENT_IDENTITIES.md).

| Key | Email | Role | Notes |
|---|---|---|---|
| superAdmin | `security-gsa@issm.test` | `GLOBAL_SUPER_ADMIN` | Privileged automation |
| coordinatorProgrammeA | `security-coordinator-a@issm.test` | `FACULTY_COORDINATOR` | Scope TEST_PROGRAMME_A |
| coordinatorProgrammeB | `security-coordinator-b@issm.test` | `FACULTY_COORDINATOR` | Scope TEST_PROGRAMME_B |
| facultyA | `security-faculty-a@issm.test` | `FACULTY` | Assignment on TEST_SECTION_A |
| facultyB | `security-faculty-b@issm.test` | `FACULTY` | Assignment on TEST_SECTION_B |
| studentA | `security-student-a@issm.test` | `STUDENT` | Enrolment on TEST_SECTION_A |
| studentB | `security-student-b@issm.test` | `STUDENT` | Enrolment on TEST_SECTION_B |
| inactiveStudent | `security-inactive-student@issm.test` | `STUDENT` | `users.status = INACTIVE` |

Create / refresh them only in the development Supabase project:

```bash
npm run identities:dry-run
CONFIRM_DEV_IDENTITY_RESET=true DRY_RUN=0 npm run identities:reset
PROVISION_HANDOFF=1 npm run identities:provision
```

Passwords are written to `.env.local` only (never commit values). Temporary `E2E_*` aliases may also be written for transitional test helpers; prefer `SECURITY_E2E_*`.

Live RLS tests skip until those values exist. Do not invent credentials in source.

# Test identities

Development-only security identities. Do not use real student information.

| Key | Role | Notes |
|---|---|---|
| superAdmin | SUPER_ADMIN | Development institution admin |
| coordinatorProgrammeA | FACULTY_COORDINATOR | Scope TEST_PROGRAMME_A |
| coordinatorProgrammeB | FACULTY_COORDINATOR | Scope TEST_PROGRAMME_B |
| facultyA | FACULTY | Assignment on TEST_SECTION_A |
| facultyB | FACULTY | Assignment on TEST_SECTION_B |
| studentA | STUDENT | Enrolment on TEST_SECTION_A |
| studentB | STUDENT | Enrolment on TEST_SECTION_B |
| inactiveStudent | STUDENT | `users.status = INACTIVE` |

Create them only in the development Supabase project:

```bash
npm run provision:dev
```

The script uses Auth Admin (`SUPABASE_SECRET_KEY`), then assigns roles, TEST academic masters, enrolments, and faculty assignments. Passwords are written to `.env.local` only.

Optional local env names (never commit values):

```
E2E_SUPER_ADMIN_EMAIL=
E2E_SUPER_ADMIN_PASSWORD=
E2E_COORDINATOR_A_EMAIL=
E2E_COORDINATOR_A_PASSWORD=
E2E_COORDINATOR_B_EMAIL=
E2E_COORDINATOR_B_PASSWORD=
E2E_FACULTY_A_EMAIL=
E2E_FACULTY_A_PASSWORD=
E2E_FACULTY_B_EMAIL=
E2E_FACULTY_B_PASSWORD=
E2E_STUDENT_A_EMAIL=
E2E_STUDENT_A_PASSWORD=
E2E_STUDENT_B_EMAIL=
E2E_STUDENT_B_PASSWORD=
E2E_INACTIVE_STUDENT_EMAIL=
E2E_INACTIVE_STUDENT_PASSWORD=
```

Addresses use a controlled `@issm.test` pattern. Document labels, not passwords.

Live RLS tests skip until those values exist. Do not invent credentials in source.

# Campus role QA

Malaysian Campus identities are separate from the Alagappa Campus identities.
Do not move an ALU account onto MUST. Credentials stay in gitignored
`.env.identities.local` and are not listed here.

The local fixture is `scripts/provision-must-campus-qa.mjs`. It runs only when
`NEXT_PUBLIC_SUPABASE_URL` is the designated development project, writes through
the database query API, and does not record a migration.

```bash
node --use-system-ca scripts/provision-must-campus-qa.mjs
```

Institution-wide programme, semester, and subject masters are reused. The
fixture adds only the MUST batch `MUST_QA_BATCH`, section `MUST_QA_SEC`, and
one assignment on an existing MUST house. Class teacher and house mentor are
assignment rows. They are not stored on the student.

## MUST Academics Admin

| | |
|---|---|
| Label | `DEV_MUST_ACADEMICS_ADMIN` |
| Email | `must-academics-admin-ui@issm.test` |
| Role | Academics `MODULE_ADMIN` |
| Campus | MUST, one active `user_campus_access` row |
| Header | MALAYSIAN CAMPUS |

Expected pages: `/academics/admin`, Students, Setup, Faculty, Faculty Mapping.

Expected access: the MUST student `MUST-QA-STU-1`, section `MUST_QA_SEC`, the
assigned MUST house, and faculty `MUST-QA-FAC-1`.

Denied: ALU students, sections, houses, and ALU faculty profiles. A direct
faculty profile read for an ALU faculty member is not returned.
`list_faculty_mapping_options` with the ALU campus returns no rows. Global
Super Admin faculty reads stay institution-wide and the Faculty page follows
the selected campus.

## MUST Faculty Coordinator

| | |
|---|---|
| Label | `DEV_MUST_ACADEMICS_COORDINATOR` |
| Email | `must-academics-coordinator-ui@issm.test` |
| Role | `FACULTY_COORDINATOR` |
| Campus | MUST, one active `user_campus_access` row |
| Scope | MUST QA programme, batch, semester, and section only |
| Header | MALAYSIAN CAMPUS |

Expected pages: Academics dashboard and the students inside that scope.

Expected access: `MUST-QA-STU-1` and `MUST_QA_SEC`.

Denied: ALU students and sections, and any academic scope outside
`MUST_QA_SEC`. An ALU campus mapping request returns no rows.

## MUST Faculty

| | |
|---|---|
| Label | `DEV_MUST_ACADEMICS_FACULTY` |
| Email | `must-academics-faculty-ui@issm.test` |
| Role | `FACULTY` |
| Campus | MUST, one active `user_campus_access` row |
| Mapping | `MUST_QA_SEC` and the reused subject |
| Header | MALAYSIAN CAMPUS |

Expected pages: Academics faculty home for the mapped section.

Expected access: student `MUST-QA-STU-1` through the section mapping. This
faculty is also the section class teacher and the mentor of the student's MUST
house, through those assignment tables.

Denied: ALU students and sections. A mapping request for the ALU campus returns
no rows.

## MUST Student

| | |
|---|---|
| Label | `DEV_MUST_ACADEMICS_STUDENT` |
| Email | `must-academics-student-ui@issm.test` |
| Role | `STUDENT` |
| Campus | `student_profiles.current_campus_id` = MUST |
| Campus grant | none |
| Header | MALAYSIAN CAMPUS |

Expected pages: the student academics home for their own profile.

Expected access: one profile, register `MUST-QA-STU-1`, active enrolment on
`MUST_QA_BATCH` / the reused semester / `MUST_QA_SEC`, and one active MUST
house assignment. Placement uses the one identity created for that profile.

Denied: other students, ALU sections, and `user_campus_access`.

## ALU identities

The existing `DEV_ACADEMICS_*` and `SECURITY_E2E_*` accounts stay on ALU.
This fixture does not change their campus, roles, or passwords.

## Production accounts

Do not seed production with this script or with SQL. Create production QA
accounts in the product:

1. Sign in as Global Super Admin.
2. Open `/super-admin/users` or `/super-admin/admins` and invite the MUST
   Academics admin, coordinator, and faculty.
3. Give each staff user the matching role and one active Malaysian campus
   grant. Do not give the student a campus grant.
4. Create the student through Admissions on the Malaysian campus, then the
   Academics handover, so there is one auth user, one `users` row, and one
   `student_profiles` row with `current_campus_id` set to MUST.
5. As the MUST Academics admin, create the MUST batch and section, enrol the
   student, assign a MUST house, map the faculty to that section and subject,
   then use the class-teacher and house-mentor actions. Do not type those
   derived values onto the student.

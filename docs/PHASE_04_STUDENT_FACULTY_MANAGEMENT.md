# Phase 4 — Users, Students, Faculty & Imports

ACAD-02, ACAD-03, and ACAD-04. Identities only. Academic placement is Phase 5.

## Identity model

```
users
  -> student_profiles   (register_number, official_email, status)
  -> faculty_profiles   (employee_id, official_email, status)
```

- Application users remain `public.users.id = auth.users.id`.
- Business identifiers are **not** primary keys.
- DEC-02 is unresolved. Login stays Supabase Auth email. `register_number` and `employee_id` are separate business keys.
- Username login is not built.

Student identity is stable. Programme / batch / semester / section are **not** stored on `student_profiles`. Those belong to `student_academic_enrolments` in Phase 5.

Faculty class mapping is **not** stored on `faculty_profiles`. That belongs to `faculty_assignments` in Phase 5.

## Student profile schema

Table: `student_profiles`

| Column | Notes |
|---|---|
| id | UUID PK |
| institution_id | Required |
| user_id | Unique, FK to `users` |
| register_number | Unique per institution (case-insensitive) |
| full_name | Required |
| official_email | Unique per institution (case-insensitive) |
| mobile | Optional |
| status | `ACTIVE`, `INACTIVE`, `COMPLETED`, `DISCONTINUED` |
| created_at / updated_at / created_by / updated_by | Audit columns |

Display labels for `COMPLETED` and `DISCONTINUED` are pending client confirmation.

A student profile corresponds to one application user with the `STUDENT` role.

## Faculty profile schema

Table: `faculty_profiles`

| Column | Notes |
|---|---|
| id | UUID PK |
| institution_id | Required |
| user_id | Unique, FK to `users` |
| employee_id | Unique per institution |
| full_name | Required |
| official_email | Unique per institution |
| phone / department / designation | Optional text, not a Department ERP master |
| status | `ACTIVE`, `INACTIVE` |

A faculty profile corresponds to one application user with the `FACULTY` role. Additional roles such as `FACULTY_COORDINATOR` are allowed later.

## User provisioning

There is no public registration. Super Admin creates or imports people.

Logical create path:

1. `requireSuperAdmin()`
2. Validate with Zod
3. Invite auth user with service role (`inviteUserByEmail`) when configured
4. Wait for `public.users` trigger row
5. Assign role
6. Create profile
7. Sync `users.status` (non-ACTIVE profile → INACTIVE user)
8. Write audit

If Supabase or the service-role key is missing, the service returns a configuration error. It does **not** pretend an auth user was created.

No shared weak passwords are generated. Custom academic email is deferred to Phase 8. Supabase Auth invitation/reset is the intended production setup path.

Deactivation does not delete the auth user. Historical rows stay. Inactive users cannot enter protected routes (`requireActiveUser` in the protected layout).

Service role is used only after Super Admin authorization, for invite/role assignment/audit. Browser bundles never receive that key.

## Import workflow

`import_jobs` + `import_job_rows`

Statuses: `UPLOADED`, `VALIDATING`, `PREVIEWED`, `IMPORTING`, `COMPLETED`, `FAILED`

Row statuses: `VALID`, `INVALID`, `IMPORTED`, `SKIPPED_DUPLICATE`, `FAILED`

Flow: upload CSV/XLSX → parse (no macros/formulas executed) → validate each row → preview valid/invalid → Super Admin confirms → server processes batches of 20 → summary → downloadable error CSV.

- Invalid rows are never imported silently.
- Confirming a `COMPLETED` job is a no-op (no duplicate users/profiles).
- Academic columns on student files are validated against Phase 3 masters and stored on the import row as `pendingAcademicMapping` for Phase 5. They are not written to `student_profiles`.
- Missing masters are not auto-created.
- Password-like columns are stripped before storage.
- Error CSV cells beginning with `= + - @` are escaped.

## Authorization

| Actor | Students | Faculty | Imports |
|---|---|---|---|
| Super Admin | Institution manage | Institution manage | Institution manage |
| Coordinator | None in Phase 4 | None in Phase 4 | None |
| Faculty | None | Own profile read | None |
| Student | Own profile read | None | None |

Coordinator is not given “read all students/faculty”. That would leak when Phase 5 scope exists.

Student/faculty self-pages derive identity from the session. Browser-supplied profile IDs are not ownership proof.

Faculty cannot edit employee ID, role, status, institution, or permissions from the self-profile screen. Personal edits stay disabled until the college confirms rules.

## RLS

Enabled and forced on `student_profiles`, `faculty_profiles`, `import_jobs`, `import_job_rows`.

- Student: `SELECT` own row only.
- Faculty: `SELECT` own faculty row only. No student-profile list.
- Super Admin: institution-scoped read/manage.
- Coordinator: no profile or import policies in Phase 4.
- Imports: Super Admin only.

Prepared live checks (skipped until Supabase is connected):

- Student A JWT selecting Student B → zero rows
- Faculty JWT cannot dump `student_profiles`
- Coordinator JWT cannot dump all profiles
- Normal user cannot read `import_jobs` / `import_job_rows`

## Audit

`STUDENT_CREATED`, `STUDENT_UPDATED`, `STUDENT_STATUS_CHANGED`  
`FACULTY_CREATED`, `FACULTY_UPDATED`, `FACULTY_STATUS_CHANGED`  
`IMPORT_CREATED`, `IMPORT_CONFIRMED`, `IMPORT_COMPLETED`, `IMPORT_FAILED`  
`USER_ROLE_ASSIGNED`, `USER_STATUS_CHANGED`

Audit stores job IDs and identifiers, not full spreadsheet rows. Production logs use IDs and error codes, not emails, phones, or row dumps.

## Routes

- `/academics/super-admin/students` — list, search, pagination, create, edit, activate/deactivate
- `/academics/super-admin/students/[id]` — profile view
- `/academics/super-admin/students/import` — preview, confirm, history
- `/academics/super-admin/faculty` and `/academics/super-admin/faculty/import` — same for faculty
- `/academics/student/profile` — own identity, mobile-safe
- `/academics/faculty/profile` — own identity, read-only
- `/api/imports/[jobId]/errors` — Super Admin error CSV

Navigation: Dashboard · Academic Masters · Students · Faculty. Later modules are not shown.

## Tests

Unit coverage for STU-01–08, FAC-01–05, IMP-01–08, SEC-01–03 (offline).

Live integration tests exist and stay skipped until environment credentials are supplied.

## Live Supabase test status

**SKIPPED — SUPABASE NOT CONFIGURED**

## DEC-02 pending

Do not switch login to register number or employee ID until the college approves DEC-02.

## Deferred to Phase 5

- `student_academic_enrolments`
- `faculty_assignments`
- Coordinator scoped student/faculty lists
- Timetable, attendance, assessments, marks, documents, email engine, reports

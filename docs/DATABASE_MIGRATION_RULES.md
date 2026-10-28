# Database migration rules

Three developers add files under `supabase/migrations/`. Timestamp collisions and edited history will break the shared development database.

## Immutable history

Merged migration files are **immutable**.

If a merged migration is wrong, write a **new** migration. Never edit another developer's already-applied file. Do not rename historical applied migrations.

## Before you create a file

1. `git checkout main` and `git pull origin main` (only if your working tree is clean).
2. List `supabase/migrations`.
3. Choose a UTC timestamp **later than every existing filename**.

Format:

```text
YYYYMMDDHHMMSS_<module>_description.sql
```

Examples:

```text
20260916093000_academics_attendance_sessions.sql
20260916104500_admissions_leads.sql
20260916120000_placements_companies.sql
20260916131500_shared_user_module_access_index.sql
```

Never reuse a timestamp. If two people pick the same second, the later developer adds at least one minute and renames **before** the PR.

## Module vs shared schema

### Shared (coordinate; do not duplicate identity)

- `users`, `roles`, `user_roles`, `user_role_scopes`
- `user_module_access`
- `student_profiles` (one student identity)
- audit (`audit_logs` and auth audit helpers)
- notification / email infrastructure

Admissions and Placements must reference the same `users` / `student_profiles` rows. Do not add `admissions_students` or `placement_students` master tables.

### Academics

- programmes, years, batches, semesters, sections, subjects
- enrolments, faculty assignments
- timetable
- future attendance, assessments, marks, academic documents

Academic placement of a student remains `student_academic_enrolments`.

### Admissions

- future admissions workflow tables only (leads, applications, offers, and so on)

### Placements

- future placement workflow tables only (companies, drives, outcomes, and so on)

## Apply

Use the shared **development** Supabase project after review:

```bash
npx supabase db push --dry-run
npx supabase db push
```

Do not recreate tables in the Dashboard Table Editor. Do not apply `supabase/seed.sql` remotely.

### Production historical-equivalence block

Never execute `20261030170000` or `20261030180000` against production project `ulfpefapjpglqrqbmgxp`. Their intended effects are already present under earlier production history. See [`PRODUCTION_MIGRATION_EQUIVALENCE_20261030.md`](./PRODUCTION_MIGRATION_EQUIVALENCE_20261030.md). SQL writer scripts refuse those versions on production with no override.

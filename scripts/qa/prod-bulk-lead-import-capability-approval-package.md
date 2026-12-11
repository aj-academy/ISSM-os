# Production approval package — PR #419 bulk lead import capability

Developer: NIKHILESH  
PR: https://github.com/aj-academy/ISSM-os/pull/419  
Migration: `supabase/migrations/20261211170000_admissions_bulk_lead_import_capability.sql`

## Safety guarantees

- Does **not** change any counsellor’s role, password, login, or membership status.
- Does **not** reassign or delete leads.
- Adds a revocable capability: `bulk_lead_import`.
- Non–Lead-Ops importers are DB-restricted to **own batches only** (`uploaded_by = auth.uid()`), with assignment forced to **FIXED_STAFF → self**.
- Lead Ops (Admin/Manager) keep institution-wide import behavior.
- Other counsellors remain denied unless separately granted.

## Client grant handling

Targeted Production grants (user UUID / email) are **not stored in this repository**.  
Keep the grant SQL in a private operator channel or local untracked file (for example `scripts/qa/*.client-grant.local.sql`, gitignored).

Generic grant template (fill placeholders offline):

```sql
insert into public.admission_staff_capability_overrides (
  institution_id, staff_user_id, capability, allowed, updated_by
)
select u.institution_id, u.id, 'bulk_lead_import', true, '<acting-admin-uuid>'::uuid
from public.users u
where u.id = '<staff-user-uuid>'
  and lower(u.email) = lower('<staff-email>')
  and u.status = 'ACTIVE'
on conflict (institution_id, staff_user_id, capability)
do update set
  allowed = excluded.allowed,
  updated_by = excluded.updated_by,
  updated_at = now();
```

Grant rollback:

```sql
update public.admission_staff_capability_overrides
set allowed = false,
    updated_by = '<acting-admin-uuid>'::uuid,
    updated_at = now()
where staff_user_id = '<staff-user-uuid>'
  and capability = 'bulk_lead_import';
```

## A. QA (required before Production)

```bash
CONFIRM_QA_BULK_IMPORT_CAPABILITY=wfjfqrhrvfxhtehipnwv \
  ISSM_QA_DATABASE_URL="<qa-postgres-url-containing-wfjfqrhrvfxhtehipnwv>" \
  node scripts/qa/apply-bulk-lead-import-capability-qa.mjs

CONFIRM_QA_BULK_IMPORT_CAPABILITY=wfjfqrhrvfxhtehipnwv \
  node scripts/qa/verify-bulk-lead-import-capability-qa.mjs
```

Expected QA outcomes:

- Granted TEST counsellor: `is_admissions_bulk_lead_importer()` true, `is_admissions_lead_ops_manager()` false
- Can only select/update own `uploaded_by` batches
- Forced self-assignment on insert
- Unauthorized counsellor remains false
- Verify script revokes the temporary QA grant

## B. Production read-only preflight (no writes)

Use a private checklist (not committed with client identifiers). Confirm:

- Target user ACTIVE + REAL + COUNSELLOR + correct institution
- Assigned lead portfolio unchanged
- No `bulk_lead_import` allowed row yet (or allowed=false)
- Membership is not Admin/Manager

## C. Production migration apply (explicit approval required)

Allowlisted: `20261211170000_admissions_bulk_lead_import_capability.sql`

```bash
ISSM_SQL_PROJECT_REF=ulfpefapjpglqrqbmgxp \
ISSM_SQL_PROJECT_CONFIRMATION=ulfpefapjpglqrqbmgxp \
CONFIRM_PRODUCTION_MIGRATION=ulfpefapjpglqrqbmgxp \
node scripts/apply-migration-file.mjs supabase/migrations/20261211170000_admissions_bulk_lead_import_capability.sql
```

### Migration rollback (schema)

Only after app no longer requires these objects — prefer revoke grants while PR #419 code is live. See migration header comments for drop order and prior RLS restore references.

## D. Merge / deploy order

1. QA apply + verify (ownership + unauthorized denial)  
2. Production read-only confirm  
3. Approve Production migration  
4. Approve individual grant (private SQL)  
5. Merge PR #419 / confirm Production health  
6. Browser: Import leads visible for grantee; portfolio unchanged; other counsellors unchanged

## Non-goals

- Do not promote counsellors to Admin/Manager  
- Do not enable bulk import for every counsellor  
- Do not disable RLS / use unrestricted service-role app paths  
- Do not commit client PII / grant UUIDs into the public repository  

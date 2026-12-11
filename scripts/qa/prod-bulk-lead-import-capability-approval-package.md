# Production approval package — PR #419 bulk lead import capability

Developer: NIKHILESH  
PR: https://github.com/aj-academy/ISSM-os/pull/419  
Migration: `supabase/migrations/20261211170000_admissions_bulk_lead_import_capability.sql`  
Grant script: `scripts/qa/grant-jacob-bulk-lead-import.sql`  
Read-only verify: `scripts/qa/prod-jacob-bulk-import-readonly-verify.sql`

## Safety guarantees

- Does **not** change Jacob’s role, password, login, or membership status.
- Does **not** reassign or delete leads.
- Adds one revocable capability row: `bulk_lead_import`.
- Lead Ops (Admin/Manager) behavior remains available via existing `is_admissions_lead_ops_manager()`.
- Other counsellors remain denied unless separately granted.

## A. QA (required before Production)

```bash
# 1) Apply migration (QA DB URL required)
CONFIRM_QA_BULK_IMPORT_CAPABILITY=wfjfqrhrvfxhtehipnwv `
  ISSM_QA_DATABASE_URL="<qa-postgres-url-containing-wfjfqrhrvfxhtehipnwv>" `
  node scripts/qa/apply-bulk-lead-import-capability-qa.mjs

# Alternative Management API path (if PAT has migrations write):
$env:ISSM_SQL_PROJECT_REF="wfjfqrhrvfxhtehipnwv"
$env:ISSM_SQL_PROJECT_CONFIRMATION="wfjfqrhrvfxhtehipnwv"
node scripts/apply-migration-file.mjs supabase/migrations/20261211170000_admissions_bulk_lead_import_capability.sql

# 2) Grant/verify/revoke against QA TEST counsellor
CONFIRM_QA_BULK_IMPORT_CAPABILITY=wfjfqrhrvfxhtehipnwv `
  node scripts/qa/verify-bulk-lead-import-capability-qa.mjs
```

Expected QA outcomes:

- `is_admissions_bulk_lead_importer()` = true for granted TEST counsellor
- `is_admissions_lead_ops_manager()` = false for that counsellor
- Import history scoped to own uploads
- Unauthorized counsellor/officer remains false
- Grant revoked at end of verify script

## B. Production read-only preflight (no writes)

Run `scripts/qa/prod-jacob-bulk-import-readonly-verify.sql` against `ulfpefapjpglqrqbmgxp`.

Expect:

- User `68672c34-7537-4b3a-9ac5-ef727f6832eb` / `jackrio0118@gmail.com` ACTIVE
- Membership `COUNSELLOR` ACTIVE
- Assigned lead count ≈ 20333
- No `bulk_lead_import` allowed row yet (or allowed=false)
- Membership is not Admin/Manager

## C. Production migration apply (explicit approval required)

1. Add to `scripts/production-migration-allowlist.txt`:

```text
20261211170000_admissions_bulk_lead_import_capability.sql
```

2. Apply one:

```bash
$env:ISSM_SQL_PROJECT_REF="ulfpefapjpglqrqbmgxp"
$env:ISSM_SQL_PROJECT_CONFIRMATION="ulfpefapjpglqrqbmgxp"
$env:CONFIRM_PRODUCTION_MIGRATION="ulfpefapjpglqrqbmgxp"
node scripts/apply-migration-file.mjs supabase/migrations/20261211170000_admissions_bulk_lead_import_capability.sql
```

### Migration rollback (schema)

Only after app no longer requires these objects:

```sql
drop function if exists public.is_admissions_bulk_lead_importer();
drop function if exists public.has_admissions_staff_capability(text);
drop table if exists public.admission_staff_capability_overrides;
-- Then restore prior import RLS / get_admission_lead_import_page from
-- 20261203190000_admissions_bulk_import_page_rpc_and_staging_bucket.sql
-- and 20260926110000_admissions_bulk_lead_intake_assignment.sql as needed.
```

Prefer forward-fix over schema drop while PR #419 code is live.

## D. Production individual grant (explicit approval required)

Before:

```sql
select capability, allowed, updated_at
from public.admission_staff_capability_overrides
where staff_user_id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
  and capability = 'bulk_lead_import';
```

Apply:

```bash
# Review then execute scripts/qa/grant-jacob-bulk-lead-import.sql on Production only
```

After:

```sql
select capability, allowed, updated_at
from public.admission_staff_capability_overrides
where staff_user_id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
  and capability = 'bulk_lead_import';
-- expect allowed = true
```

### Grant rollback (preferred; keeps schema)

```sql
update public.admission_staff_capability_overrides
set allowed = false,
    updated_by = '<acting-admin-uuid>',
    updated_at = now()
where staff_user_id = '68672c34-7537-4b3a-9ac5-ef727f6832eb'
  and capability = 'bulk_lead_import';
```

## E. Merge / deploy order

1. QA apply + verify  
2. Production read-only confirm  
3. Approve Production migration  
4. Approve Jacob grant  
5. Merge PR #419 (if not already) / confirm Vercel production health  
6. Jacob browser: Import leads visible; Source filter; portfolio still ~20333

## Non-goals

- Do not promote Jacob to Admin/Manager  
- Do not enable bulk import for all counsellors  
- Do not disable RLS / use unrestricted service-role app paths  
- Do not resend invites or rotate Jacob’s password  

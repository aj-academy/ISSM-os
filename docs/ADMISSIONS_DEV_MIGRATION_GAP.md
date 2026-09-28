# Admissions DEV migration gap (enablement)

**Project:** `ulfpefapjpglqrqbmgxp` (DEV only)  
**Cause of PGRST205:** unapplied repository migrations — PostgREST cannot see `admission_*` tables because they were never created. Not a wrong project, not RLS, not naming alone.

## Canonical table prefix

Application code and migrations use **`admission_`** (singular), e.g. `admission_leads`.  
Staff permissions remain on **`admissions_staff_memberships`** (plural).

## Already on DEV (remote migration list)

Includes foundation `20260916200000_admissions_access_foundation` (creates `admissions_staff_memberships`).

Note: remote versions `20260926120000` / `20260926140000` are **placement** migrations (`placement_offers_lazy_expiry`, `placement_joinings`), not the Admissions files with the same timestamps in this repo.

## Pending Admissions migrations (apply in order)

1. `20260918200000_admissions_remove_finance_officer.sql`
2. `20260918210000_admissions_core_masters.sql`
3. `20260925120000_admissions_applicant_application_foundation.sql`
4. `20260925130000_admissions_lead_enquiry_crm.sql`
5. `20260925140000_admissions_documents_verification.sql`
6. `20260925150000_admissions_eligibility_assessment.sql`
7. `20260925160000_admissions_interview_management.sql`
8. `20260925170000_admissions_selection_offers.sql`
9. `20260925180000_admissions_confirmation.sql`
10. `20260925190000_admissions_student_handover.sql`
11. `20260925200000_admissions_post_handover_cancellation.sql`
12. `20260925210000_admissions_auth_provisioning_hardening.sql`
13. `20260926110000_admissions_bulk_lead_intake_assignment.sql`
14. `20260926120000_admissions_crm_operations.sql` *(timestamp collides with placement — apply via name-based `scripts/apply-migration-file.mjs`)*
15. `20260926130000_admissions_mis_reporting.sql`
16. `20260926140000_admissions_lead_source_integrations.sql` *(timestamp collision — same)*
17. `20260926150000_admissions_integrations_hardening.sql`
18. `20260927120000_admissions_lead_tracker_reliability.sql`
19. `20260927180000_admissions_communications_automation.sql`

## Apply (requires write PAT or DB URL)

Current agent `SUPABASE_ACCESS_TOKEN` can **list** migrations and run **read-only** SQL only.

- Migrations API returns `403 database_migrations_write`
- `/database/query` DDL returns `cannot execute CREATE TABLE in a read-only transaction`

Provide a Management PAT with `database_migrations_write` **or** `SUPABASE_DB_URL`, then:

```bash
# non-colliding versions
node scripts/apply-remote-migrations.mjs apply-one 20260918210000_admissions_core_masters.sql
# …continue in order…

# colliding timestamps
node scripts/apply-migration-file.mjs supabase/migrations/20260926120000_admissions_crm_operations.sql
node scripts/apply-migration-file.mjs supabase/migrations/20260926140000_admissions_lead_source_integrations.sql

# refresh PostgREST
node scripts/apply-remote-migrations.mjs reload
```

## After schema

```bash
node scripts/provision-admissions-uat-identities.mjs
node scripts/seed-admissions-uat-data.mjs
```

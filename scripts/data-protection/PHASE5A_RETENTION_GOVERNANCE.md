# Phase 5A — Data Retention & Legal Hold Governance

**Status:** Application + SQL migration prepared for review.  
**Not applied to production.** No physical purge executor.

## Scope

- Institution-scoped retention policy drafts/activation with version history
- Legal holds (create → approve/reject → release) with scoped targets
- Read-only deletion eligibility engine (`ELIGIBLE` | `BLOCKED` | `REVIEW_REQUIRED`)
- GSA workspace at `/super-admin/data-protection/retention`

## Explicit non-goals

- No physical DELETE / TRUNCATE / Storage purge
- No Gate A / Gate B Document Recovery activation
- No invented legally mandatory retention periods (draft defaults require owner/legal approval)
- Phase 5A eligibility never returns `physicalPurgeAuthorized: true`

## Migration

`supabase/migrations/20261019180000_data_protection_retention_governance.sql`

## Security

- Mutating and evaluation RPCs require `is_canonical_global_super_admin()`
- Tables: ENABLE + FORCE RLS; REVOKE ALL from `public`/`anon`/`authenticated`/`service_role`
- App layer: `requireCanonicalGlobalSuperAdmin()` on services **and** server actions / route guard
- Deploy safety: `ISSM_RETENTION_GOVERNANCE_ENABLED` defaults **OFF** (nav hidden, route shell, actions blocked)
- Institution FK isolation on all governance rows
- `RECORD_IDS` hold targets validated for `ADMISSIONS_LEAD` / `DELETION_REQUEST` ownership
- Eligibility prefers DB-verified status/anchor/approval; caller inputs are not authoritative
- Active legal holds return `LEGAL_HOLD_ACTIVE` from `data_protection_deletion_request_eligibility`
- Activation uses `pg_advisory_xact_lock` per institution/category
- Phase 5A eligibility never sets `physicalPurgeAuthorized: true`

## Isolated QA

- Bootstrap: `scripts/data-protection/phase5a-retention-qa-bootstrap.sql` (QA only)
- Runner: `scripts/data-protection/phase5a-retention-rpc-qa.mjs` (loads `.env.storage-qa.local`, refuses production)

## Phase 5B (recommended next)

- Wire deletion-request preview `retentionNote` to live eligibility
- Staff-visible hold indicators (read-only)
- Scheduled retention expiry reporting (still no purge)
- Campus-scoped policies if product requires
- Owner-approved purge executor behind dual controls (separate authorization)

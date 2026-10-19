# Phase 5A — QA-only SQL apply request (awaiting owner confirmation)

**Target:** isolated Supabase `wfjfqrhrvfxhtehipnwv` only  
**Production `ulfpefapjpglqrqbmgxp`:** forbidden  

## Current readiness (read-only probe)

- Phase 5A tables + core RPCs: **present**
- Gate B latch: **OFF**
- Synthetic GSA: `phase4-gsa-wfjfqr@issm-qa.test` (ACTIVE)
- Non-GSA QA accounts: legacy SUPER_ADMIN + STUDENT present
- **Pending QA-only object:** `list_data_protection_governance_institutions()` (**missing**)

## Exact pending SQL (narrow)

Apply **only**:

`scripts/data-protection/phase5a-qa-apply-pending.sql`

- Creates/replaces the missing GSA institution-picker RPC
- No bulk `db push`
- No Gate A/B SQL
- No production endpoints

Optional full re-apply (only if objects regress):

1. `scripts/data-protection/phase5a-retention-qa-bootstrap.sql`
2. `supabase/migrations/20261019180000_data_protection_retention_governance.sql`

## Confirmation required

Reply with exact text:

`CONFIRM QA SQL APPLY: wfjfqrhrvfxhtehipnwv Phase 5A only`

Only then may an agent execute the pending SQL against the QA database URL from `.env.storage-qa.local`.
After apply, live GSA browser QA can proceed with `ISSM_RETENTION_GOVERNANCE_ENABLED=true` against QA.

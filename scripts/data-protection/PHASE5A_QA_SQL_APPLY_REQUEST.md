# Phase 5A — QA-only SQL apply request (awaiting owner confirmation)

**Target:** isolated Supabase `wfjfqrhrvfxhtehipnwv` only  
**Production `ulfpefapjpglqrqbmgxp`:** forbidden  

## Current readiness (read-only probe)

As of the latest probe:

- Phase 5A tables + RPCs: **present**
- Legal-hold wiring in deletion-request eligibility: **present**
- Gate B latch: **OFF**
- Synthetic GSA account: **present**
- **QA SQL apply needed: NO** (already applied during prior isolated RPC QA)

## If a re-apply is ever required

Apply **only** these files, in order, via targeted SQL (no `db push`):

1. `scripts/data-protection/phase5a-retention-qa-bootstrap.sql` (idempotent deps)
2. `supabase/migrations/20261019180000_data_protection_retention_governance.sql`

Do **not** apply Gate A/B activation SQL. Do **not** enable Gate B.

## Confirmation required

Reply with exact text:

`CONFIRM QA SQL APPLY: wfjfqrhrvfxhtehipnwv Phase 5A only`

Only then may an agent execute the two files above against the QA database URL from `.env.storage-qa.local`.

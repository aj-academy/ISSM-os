# Phase 5C — Real SQL QA track (preparation only)

**Status:** Prepared. **Not executed** in this review.

## Authorization gates

| Target | Apply SQL? |
|--------|------------|
| Production (`ulfpefapjpglqrqbmgxp`) | **NEVER** without separate production authorization |
| Shared QA (`wfjfqrhrvfxhtehipnwv`) | **Only** with explicit owner confirmation phrase |
| Disposable local Postgres | Allowed when available without production credentials |

This environment had **no disposable Docker/Postgres** and **no authorized shared-QA apply** during the security review. Do not invent pass results.

## Dependency apply order (exact)

1. `20261016190000` Gate A document recovery (if document recovery path required; not needed solely for retention tables)
2. `20261019140000` Gate B — **creates** `data_protection_runtime_flags`
3. `20261019180000` Phase 5A retention governance
4. `20261020190000` Phase 5B governance integration
5. `20261020200000` Phase 5C hardening (adds `retention_governance_mutations_enabled`, dual-control release)

Phase 5C also `create table if not exists data_protection_runtime_flags` for resilience if Gate B is absent, then `add column if not exists retention_governance_mutations_enabled`. Preferred sequence still includes Gate B first.

**Do not** use bulk `supabase db push` against shared/production.

## Required cases (when separately authorized)

1. PENDING_RELEASE still blocks `data_protection_deletion_request_eligibility` → `LEGAL_HOLD_ACTIVE`
2. Independent release approval succeeds; hold becomes RELEASED
3. Self-approval / self-reject denied
4. Concurrent approve vs reject — one wins, other CONFLICT; hold never silently unprotected
5. Forced audit failure rolls back release decision (same transaction)
6. Legacy `release_data_protection_legal_hold` only requests (PENDING_RELEASE), never RELEASED in one step
7. Cross-institution target / report filter denial
8. Latch OFF blocks all retention/hold mutations
9. Latch ON permits only canonical GSA mutations
10. Latch reset OFF after QA
11. Confirm no physical purge path / `physicalPurgeAuthorized` false

## Latch QA discipline

```sql
-- After QA mutations only (authorized QA DB):
update public.data_protection_runtime_flags
set retention_governance_mutations_enabled = false
where id = 1;
```

Never leave QA latch ON unattended. Never touch production latch.

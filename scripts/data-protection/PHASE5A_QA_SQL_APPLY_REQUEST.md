# Phase 5A — QA-only SQL apply

**Target:** isolated Supabase `wfjfqrhrvfxhtehipnwv` only  
**Production `ulfpefapjpglqrqbmgxp`:** forbidden  

## Status

- Owner confirmation received: `CONFIRM QA SQL APPLY: wfjfqrhrvfxhtehipnwv Phase 5A only`
- Applied: `scripts/data-protection/phase5a-qa-apply-pending.sql` via `phase5a-qa-apply-pending.mjs`
- Result: `list_data_protection_governance_institutions()` present; Gate B remains **OFF**
- Live GSA browser QA: **PASS** (6/6 Playwright)

## Do not re-apply to production

Production Phase 5A SQL remains unapplied by design.

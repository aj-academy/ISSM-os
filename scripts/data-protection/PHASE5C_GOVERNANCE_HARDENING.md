# Phase 5C — Advanced governance & release hardening

## Status

Review-only. **No production SQL. No shared QA SQL without separate explicit approval.**

## Prerequisites verified

- Phase 5A merged (PR #234); production SQL still unapplied; app flag OFF.
- Phase 5B merged (PR #235, merge `1c6290b`); production SQL still unapplied.
- Gate A/B Document Recovery not active.

## Scope delivered

1. **Dual-control legal hold release** — `ACTIVE` → `PENDING_RELEASE` → `RELEASED` (or back to `ACTIVE` on reject). Requester cannot approve/reject own release. Hold remains protective until `RELEASED`. Audit events + advisory lock.
2. **Trash soft indicators** — batch RPC + GSA trash column using Phase 5B soft labels only.
3. **Governance oversight** — report queues for pending holds, pending release approvals, draft policies awaiting approval, coverage, blocked deletion requests.
4. **DB mutation latch** — `retention_governance_mutations_enabled` default **false** on `data_protection_runtime_flags`. App env flag alone is not a DB security gate. Authorized reads remain available when SQL is applied.
5. **No physical purge** — `physicalPurgeAuthorized: false` preserved.

## Migration

`supabase/migrations/20261020200000_data_protection_phase5c_governance_hardening.sql`

## QA release track (focused)

Reuse existing Phase 5A/5B unit + migration contract tests. New unit suite:

- `tests/unit/data-protection-phase5c-governance.test.ts`

### Isolated QA SQL apply (NOT authorized by this PR)

Do **not** apply Phase 5A/5B/5C SQL to shared QA (`wfjfqrhrvfxhtehipnwv`) without a separate owner confirmation phrase.

When separately authorized, suggested order:

1. Phase 5A retention governance
2. Phase 5B integration
3. Phase 5C hardening (latch remains OFF)
4. Optional disposable RPC smoke (dual-control release SoD, latch deny, soft indicators, report queues)

### Explicitly out of scope for this track

- Phase 4 Gate A/B activation
- Production SQL
- Physical purge
- Storage production changes
- Automatic merge/deploy

## Activation (future, separate authorization)

1. Apply SQL on target with latch OFF.
2. Deploy app with `ISSM_RETENTION_GOVERNANCE_ENABLED` still OFF until owner green-light.
3. Separate change: set `retention_governance_mutations_enabled = true` **and** app flag ON.

Never treat the application flag alone as database authorization.

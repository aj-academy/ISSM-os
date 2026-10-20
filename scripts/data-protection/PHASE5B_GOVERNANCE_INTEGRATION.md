# Phase 5B — Retention & Deletion Governance Integration

**Status:** Application + review-only SQL prepared.  
**Production Phase 5A SQL:** still unapplied. Feature flag `ISSM_RETENTION_GOVERNANCE_ENABLED` remains default OFF.

## Scope

- Live `retentionGovernance` + `retentionNote` on deletion-request preview (fail closed)
- Staff preview redaction: soft status only (no hold counts/reasons/policy internals)
- Soft staff indicators (`LEGAL HOLD ACTIVE`, `RETENTION ACTIVE`, …) without confidential hold reasons
- Approve/batch eligibility returns `RETENTION_BLOCKED` when active retention window is unexpired
- GSA governance reporting tab (real aggregates)
- Separation of duties: hold requester cannot approve/reject own hold; policy creator cannot activate when `requires_approval`
- No physical purge / no Gate A/B / no Storage mutations

## Migration

`supabase/migrations/20261020190000_data_protection_phase5b_governance_integration.sql`  
Depends on Phase 5A (`20261019180000`). Review only — do not auto-apply.

## Release safety

- Retention nav/actions remain behind `ISSM_RETENTION_GOVERNANCE_ENABLED`
- Reporting returns `UNAVAILABLE` when Phase 5B RPC missing
- Preview fails closed when retention evaluation errors
- `physicalPurgeAuthorized` always false in SQL and parsers

## Phase 5C recommendations

- Dual-control hold release beyond GSA gate
- Wire staff soft indicator RPC into Trash list rows
- Campus-scoped retention policies
- Authorized purge executor (separate dual-control program)

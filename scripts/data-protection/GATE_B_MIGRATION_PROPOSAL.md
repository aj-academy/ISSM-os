# Gate B migration proposal (NOT FOR AUTOMATIC PROD APPLY)

**Branch:** `feature/phase4-gateb-migration-proposal`
**Migration:** `supabase/migrations/20261019140000_data_protection_gate_b_latch.sql`
**Status:** Proposal only. Latch defaults OFF. Not applied to production.

## Dependency / ordering

1. **Prerequisite (pending):** Gate A `20261016190000_data_protection_document_recovery.sql` must exist on the target DB first.
2. **Then:** apply this Gate B migration (wrappers + latch OFF + executor EXECUTE only).
3. **Then:** deploy app executor wiring (`ISSM_DOCUMENT_RECOVERY_DATABASE_URL` + `SET LOCAL ROLE`). Ops must `GRANT issm_document_recovery_executor TO <server_db_login>`.
4. **Only after owner authorization:** enable latch + `ISSM_DOCUMENT_RECOVERY_ENABLED` (separate activation change).

App mutations use `src/server/db/document-recovery-executor.ts` (direct SQL) — not PostgREST `authenticated` EXECUTE.

## Compatibility with pending Gate A

- Gate B renames Gate A function bodies to `*_gate_a_impl` once, then installs latch wrappers with the original names.
- Does **not** edit historical Gate A SQL.
- Does **not** re-GRANT EXECUTE to `PUBLIC` / `anon` / `authenticated`.
- Explicitly REVOKEs from `service_role` as hardening; EXECUTE only to `issm_document_recovery_executor` (NOLOGIN).

## Deployment guardrails

- Keep this migration out of automatic production deployment until explicitly approved.
- Do not enable `document_recovery_mutations_enabled`.
- Do not grant executor membership to student/staff/authenticated roles.

## Security review

See `scripts/data-protection/GATE_B_SECURITY_REVIEW.md` (PASS with required hardening).

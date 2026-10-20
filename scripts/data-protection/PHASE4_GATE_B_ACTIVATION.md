# Phase 4 Gate B — RPC activation (design + isolated harness)

**Status:** Design documentation + **isolated** bootstrap SQL for a future PR.
Not implemented by Gate A. **Not authorized for production.**

**Harness artifact:** `scripts/data-protection/gate-b-latch-bootstrap.sql`
(applied only inside `phase4-isolated-db-harness.mjs` Gate B checks).

## Problem

The application flag `ISSM_DOCUMENT_RECOVERY_ENABLED` is process-local. It does
**not** stop PostgREST from executing database functions that hold
`GRANT EXECUTE … TO authenticated`.

Gate A therefore installs Phase 4 schema with mutating RPCs **revoked** from
`PUBLIC`, `anon`, and `authenticated`.

## Mutating RPCs (must stay locked until Gate B)

- `data_protection_begin_document_quarantine(uuid, text, text, text)`
- `data_protection_finalize_document_quarantine(uuid, text, text, bigint, text, text, text)`
- `data_protection_finalize_document_restore(uuid, uuid, text)`
- `data_protection_mark_document_recovery_failed(uuid, text, text, boolean)`

## Preferred Gate B design (least privilege)

1. **DB latch (default OFF)**  
   Small settings row or GUC-backed table, e.g.
   `public.data_protection_runtime_flags(document_recovery_mutations_enabled boolean not null default false)`.  
   Each mutating RPC raises `DATA_PROTECTION_FORBIDDEN` when the latch is false.

2. **Server-only EXECUTE path**  
   App wiring: `src/server/db/document-recovery-executor.ts` connects via
   `ISSM_DOCUMENT_RECOVERY_DATABASE_URL`, `SET LOCAL ROLE issm_document_recovery_executor`,
   and sets JWT `sub` so Gate A `auth.uid()` checks remain.  
   Do **not** re-grant EXECUTE to broad `authenticated` solely because the
   Vercel flag is true. Do **not** call mutating RPCs via PostgREST service_role
   (Gate B revokes that too).

3. **Dual control**  
   Latch ON **and** `ISSM_DOCUMENT_RECOVERY_ENABLED=true` required before any
   live quarantine/restore. Either control alone is insufficient.

4. **Activation order**  
   Verified backup → enable latch via controlled migration/admin RPC → set
   Vercel flag → smoke test on OTHER fixtures → monitor audits.

5. **Deactivation**  
   Flag OFF first, then latch OFF (or REVOKE EXECUTE again). Soft-hidden rows
   remain recoverable after re-activation.

## Explicitly out of scope for Gate A

- Granting `authenticated` EXECUTE on mutating RPCs  
- Implementing the latch table or activation RPCs  
- Enabling production Document Recovery  

## Read-only surfaces

GSA `SELECT` on `data_protection_document_recovery` (RLS) and application
preview/list paths that only read rows remain available when schema exists.
They must not call mutating RPCs.

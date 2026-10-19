# Gate B security review (isolated design)

**Date:** 2026-10-19  
**Scope:** `gate-b-latch-bootstrap.sql` + `PHASE4_GATE_B_ACTIVATION.md`  
**Verdict:** **PASS with required production hardening** (documented below).  
**Latch NOT enabled in production.**

## Checklist

| # | Requirement | Result |
|---|---|---|
| 1 | Latch defaults FALSE | PASS (`insert … false` / `default false`) |
| 2 | Mutating RPCs blocked while latch OFF | PASS (harness: executor + latch OFF → `DATA_PROTECTION_FORBIDDEN`) |
| 3 | No EXECUTE for PUBLIC / anon / authenticated | PASS (explicit REVOKE; harness JWT deny) |
| 4 | Executor not assumable by students/staff JWTs | PASS (`nologin`; no grant to `authenticated`) |
| 5 | Trusted server path must still enforce GSA/institution auth | PASS (Gate A impl bodies retain authz; wrappers do not weaken them) |
| 6 | SECURITY DEFINER + `search_path = public` | PASS on wrappers + assert |
| 7 | No bypass via PostgREST authenticated | PASS; **see hardening for `service_role`** |
| 8 | Mutations remain auditable / idempotent / institution-scoped | PASS (impl unchanged) |
| 9 | Dual control (latch + app flag) | PASS by design; app flag enforced in TS before RPC |
| 10 | Gate A lockdown preserved until Gate B auth | PASS (Gate B is additive wrappers; no authenticated re-GRANT) |

## Executor role assessment

- Role: `issm_document_recovery_executor` (`NOLOGIN`).
- Intended callers: server-side only via `SET ROLE` / membership from a locked-down DB login — **not** end-user JWTs.
- Harness grants `executor` to `postgres` for test `SET ROLE` only.
- **Production must not** grant `executor` to `authenticated`, `anon`, or student/staff roles.
- SECURITY DEFINER wrappers run as owner; JWT `sub` still drives `auth.uid()` inside Gate A impls.

## Required production hardening (before any Gate B apply)

1. Explicitly `REVOKE EXECUTE … FROM service_role` on mutating wrappers **unless** the approved server path is deliberately the service-role key **and** latch+app-flag remain mandatory. Prefer executor-only + `SET LOCAL ROLE`.
2. Application Gate B change: after `assertDocumentRecoveryEnabled()` and GSA/staff authz, call RPCs via executor-capable DB client — **do not** re-GRANT `EXECUTE` to `authenticated` (that would undo Gate A).
3. Do not enable latch until Gate A is applied, verified, and owner authorizes activation.
4. Keep `document_recovery_mutations_enabled = false` as the shipped default.

## Residual risks

- Dual control is split (DB latch + process env). Misconfigured host env alone must not unlock DB (latch OFF covers this).
- Storage object-byte DR remains separate from Gate B SQL.

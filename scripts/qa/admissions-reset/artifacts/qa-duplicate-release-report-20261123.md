# ISSM Admissions — Duplicate Detection QA / Release Report

Date: 2026-11-23  
Branch: `fix/p0-lead-desk-load-zero-records`  
Target: QA Preview only (no Production deploy)

## Changes prepared

1. **Institution-wide pre-create duplicate warning** with restricted copy (no PII / no profile link).
2. **Assign/reassign permission correction**: GSA / MODULE_ADMIN / ADMISSIONS_ADMIN only. Manager retains lead-ops visibility/import/inbox but cannot assign.
3. **Staff manual duplicate history**: `createLead` EXISTING_LEAD paths record Duplicate Inbox rows (`OTHER`, `STAFF:<userId>:<email>`, existing lead id, timestamp) without storing attempted name/email/mobile.
4. **QA Preview allowlist** entry for this branch in `scripts/vercel-ignore-build.mjs`.

## Role notes

- `ADMISSIONS_OFFICER` is **not** a first-class `admissions_staff` role.
- QA identity `admissions-officer-ui@issm.test` is provisioned as **COUNSELLOR**.
- Closest non-ops writer proxy: `APPLICATION_REVIEWER`.

## QA DB probe

Script: `scripts/qa/admissions-reset/qa-duplicate-final-gate.mjs`  
Result: PASS (RPC duplicate block, one active lead, history insert, closed allows create; synthetic rows cleaned up).

## Gates (local prep)

See agent final response for PASS/FAIL matrix after lint/typecheck/unit/build/preview.

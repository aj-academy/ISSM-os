# QA storage accessor isolation reconciliation (PR #426)

**Status:** PREPARED — not executed  
**Developer:** NIKHILESH  
**QA project:** `wfjfqrhrvfxhtehipnwv`  
**Production:** `ulfpefapjpglqrqbmgxp` — forbidden

## Why

Permanent QA Document Compliance install may have replaced
`public.academic_documents_storage_can_access(text)` with the simplified
`20261023090000` SQL body (no `auth.uid()`, no REAL/TEST, no operational scope).

Corrected Production migration `20261212162000` **aborts** when isolation markers
are missing. Exact Production MD5 inequality alone does **not** abort (NOTICE only).

## Package

- Diagnosis + restore SQL: `QA_STORAGE_CAN_ACCESS_ISOLATION_RECONCILE.sql`
- Source lineage: `supabase/migrations/20261119110000_isolation_post_m8_rpc_and_storage_scope.sql`

## Required authorization before QA execute

1. Explicit NIKHILESH approval to run on QA only.
2. Confirm SQL Editor project ref is `wfjfqrhrvfxhtehipnwv`.
3. Run section 0–1 diagnosis first; only then section 2–3.
4. Do **not** run against Production.

## After reconcile

Re-apply / retry `20261212162000` on QA. Path helpers, submissions scope policy,
and trigger are not modified by this reconcile package.

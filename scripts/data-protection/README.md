# Data Protection Phase 2 — isolated DB harness

Runs real PostgreSQL security tests for deletion requests **without** touching
production (`ulfpefapjpglqrqbmgxp`, currently 122 migrations).

## Requirements

- Node.js 20+
- Packages: `embedded-postgres`, `pg` (install into `.tmp-phase2-db` or globally)

```powershell
mkdir .tmp-phase2-db
cd .tmp-phase2-db
npm init -y
# fix package name if needed, then:
npm install embedded-postgres pg
cd ..
$env:PHASE2_PG_PORT='55434'
node scripts/data-protection/phase2-isolated-db-harness.mjs
```

The harness:

1. Starts an embedded Postgres cluster under `.tmp-phase2-db/data`
2. Applies a minimal auth/schema bootstrap
3. Applies Phase 1 restore migration `20261015133000`
4. Applies Phase 2 migration `20261015180000`
5. Executes RLS/role/workflow/concurrency/audit assertions

This is **not** a full Supabase Auth stack. JWT subject is simulated via
`request.jwt.claim.sub` + `SET LOCAL ROLE authenticated`.

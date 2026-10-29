# Deployment architecture

ISSM College OS is **one** Next.js App Router application deployed to **one** Vercel project, backed by **one** Supabase project (Auth + PostgreSQL).

## Runtime shape

```text
Browser
  → Vercel (Next.js)
      → Supabase Auth (session cookies)
      → Supabase Postgres (RLS + SECURITY DEFINER RPCs)
```

| Layer | Owner |
|---|---|
| Git production branch | `main` |
| Hosting | Vercel production deployment from `main` |
| Preview deployments | **Disabled currently** (production `main` only) |
| Database / Auth | Shared Supabase development project today; production Supabase later |
| Modules | Academics, Admissions, Placements — same app, same Auth |

## What deploys with `main`

- App Router pages and server actions
- `src/proxy.ts` session refresh / route gates
- Shared UI shell (UI-01 Admissions-approved standard)
- Migration **files** under `supabase/migrations/`

Creating a migration file and applying it to Supabase are **separate** actions. Merging to `main` does not automatically run `supabase db push`.

## Schema-dependent releases (required order)

Do **not** deploy application code that hard-requires new database columns before those columns exist in the target Supabase project.

Preferred order for additive, schema-dependent features:

1. Land and apply the **additive backward-compatible migration** on the target database
2. **Verify** the new columns/constraints exist (read-only schema check)
3. Deploy / merge the **application code** that selects or writes those columns

Acceptable alternative:

1. Deploy **backward-compatible** application code first (legacy select/write path still works)
2. Apply the additive migration
3. Enable or rely on the new-column path

Incident lesson (Vendor Directory / PR #299): shipping code that selected `company_name` / invite-audit columns before production migration caused `/admissions/integrations/vendors` to 500 until the migration was applied.

## Environments

| Environment | App URL | Supabase |
|---|---|---|
| Local development | `http://localhost:3000` | Shared development project |
| Production (Vercel `main`) | Production hostname via `NEXT_PUBLIC_APP_URL` | Same development project until a dedicated production project is provisioned |

See [`VERCEL_ENVIRONMENTS.md`](VERCEL_ENVIRONMENTS.md) and [`SUPABASE_AUTH_DEPLOYMENT.md`](SUPABASE_AUTH_DEPLOYMENT.md).

## Hardening owned by Phase 8E

- Auth callback uses **request origin** (no localhost leftover for code exchange redirects)
- Password-reset links resolve through `resolveAppUrl()` (rejects localhost on Vercel)
- Security headers: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`
- Health endpoint returns only `{ "status": "ok" }`
- Protected layouts stay `force-dynamic`
- Privileged clients remain `server-only`

## Explicitly out of scope

Attendance, Assessments, Marks, Admissions/Placement business workflows, WhatsApp, Resend production sending, UI redesign.

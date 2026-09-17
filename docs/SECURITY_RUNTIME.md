# Security runtime

Operational security for the deployed College OS. Complements [`SECURITY_ARCHITECTURE.md`](SECURITY_ARCHITECTURE.md).

## Server / client boundary

| Material | Location |
|---|---|
| Publishable Supabase key | Browser + server (`NEXT_PUBLIC_*`) |
| `SUPABASE_SECRET_KEY` | Server only (`src/lib/env/server.ts`, `service-role-client.ts` with `server-only`) |
| `CRON_SECRET`, Resend secrets | Server only |
| Privileged client | Never imported from Client Components |

CI / `npm run check:bundle-secrets` fails if privileged names/values appear in `.next/static`.

## Private data caching

- `(protected)` layout sets `export const dynamic = "force-dynamic"`
- Personalized dashboards and API routes that return private data use `force-dynamic` and/or `Cache-Control: no-store`
- Do not globally disable caching for static public assets

## Error handling

- Client-facing errors go through `AppError` / `toSafeClientError`
- Browser must not receive SQL, stack traces, tokens, or provider internals
- Server logs use `logger` with key redaction (`password`, `token`, `secret`, …)

## Security headers (production)

Configured in `next.config.ts` for all routes:

| Header | Value |
|---|---|
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `DENY` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` |
| `X-Powered-By` | removed (`poweredByHeader: false`) |

### CSP

**Not enabled yet.** A Content-Security-Policy must allow Next.js inline/bootstrap scripts and Supabase Auth endpoints without breaking login. Track as follow-up work after measuring a report-only policy.

## Health endpoint

`GET /api/health` → `{ "status": "ok" }` only. No Supabase, schema, or configuration details.

## Module and RLS expectations

- Academic-only users cannot enter Admissions/Placements dashboards via URL
- Students cannot elevate into staff roles through UI or API
- RLS remains forced on sensitive tables; no broad `USING (true)` for institutional data
- Auth audit (`AUTH_LOGIN` / `AUTH_LOGOUT`) uses session RPC / privileged writer; failures must not break login/logout

## Logging rules

Allowed: error codes, action names, entity ids, HTTP status classes.  
Forbidden: passwords, JWTs, cookies, secret keys, full session dumps, unnecessary PII in info logs.

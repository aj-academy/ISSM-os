# Smart login — QA acceptance

## Environment gates (mandatory before any browser QA)

| Check | Required |
|---|---|
| Supabase project | `wfjfqrhrvfxhtehipnwv` (QA) |
| Forbidden Production ref | `ulfpefapjpglqrqbmgxp` must not appear in effective env |
| Identity scripts | Synthetic QA identities only; no password rotation |
| Outbound notifications / jobs | Disabled for local QA |
| Port | Free local port (`3005` this run) |
| Desktop dirty tree | Untouched |

## Browser acceptance checklist

- [x] Sign in from `/login` with email/password only
- [x] No “Sign in as” role dropdown on unified or module logins
- [x] GSA → `/super-admin/dashboard`
- [x] Single-module users → correct workspace (Admissions Admin/Officer, Academics Admin/Coordinator/Student, Placements Head)
- [ ] Multi-module non-GSA chooser — **NO VALID QA IDENTITY** (not claimed)
- [x] Campus selector respects grants where shown (`QA Review Campus`; no expanded invent)
- [x] Unauthorized navigation denied (cross-module + elevation attempts)
- [x] Logout + re-login works (GSA ACC-01)
- [x] Session restore after refresh (GSA users page)
- [x] Mobile viewport usable (390×844 Chromium)
- [ ] PWA installed shell — **NOT EXERCISED** on this pass (mobile browser viewport only)
- [x] PR #311 scroll unit regression (`admissions-login-scroll`) still PASS; scrolling merge present on `origin/main` (`9ced022`)

## Evidence log

| Date | Runner | QA project confirmed | Notes | Verdict |
|---|---|---|---|---|
| 2026-11-09 | Agent (worktree) | YES — `.env.local` QA-only; integrations disabled | Playwright live auth + acceptance screenshots under `docs/auth/qa-evidence/` | CONDITIONAL PASS |
| 2026-11-09 | Agent (worktree) | YES | Faculty Auth probe: **BLOCKED** (4 approved packs Auth-FAIL; no password reset). Inactive SECURITY_E2E pack Auth-FAIL. Faculty landing covered by unit CASE B + AUTH-F04. | Faculty live **BLOCKED**; inactive live **BLOCKED** |

## Production

**PRODUCTION_CHANGES: NONE** — no Production DB writes, auth mutations, or deploys from this workstream.

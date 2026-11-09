# Smart login — QA acceptance

## Environment gates (mandatory before any browser QA)

| Check | Required |
|---|---|
| Supabase project | `wfjfqrhrvfxhtehipnwv` (QA) |
| Forbidden Production ref | `ulfpefapjpglqrqbmgxp` must not appear in effective env |
| Identity scripts | Synthetic QA identities only; no password rotation |
| Outbound notifications / jobs | Disabled for local QA |
| Port | Free local port |
| Desktop dirty tree | Untouched |

## Browser acceptance checklist

- [ ] Sign in from `/login` with email/password only
- [ ] No “Sign in as” role dropdown on unified or module logins
- [ ] GSA → `/super-admin/dashboard`
- [ ] Single-module users → correct workspace
- [ ] Multi-module users → `/` chooser with only authorized modules
- [ ] Campus selector respects grants (no expanded default)
- [ ] Unauthorized navigation denied
- [ ] Logout + re-login works
- [ ] Session restore after refresh
- [ ] Mobile viewport usable; PWA shell navigation where installed
- [ ] PR #311 sidebar scroll + bounded tables still intact

## Evidence log

| Date | Runner | QA project confirmed | Notes | Verdict |
|---|---|---|---|---|
| 2026-11-09 | Agent (worktree) | NO — worktree has no `.env` / `.env.local` | Playwright/browser QA not launched; Production ref never loaded | BLOCKED |

## Production

**PRODUCTION_CHANGES: NONE** — no Production DB writes, auth mutations, or deploys from this workstream.

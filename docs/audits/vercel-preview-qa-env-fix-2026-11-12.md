# Vercel Preview fix note (2026-11-12)

Root cause: Preview build used Production `NEXT_PUBLIC_SUPABASE_URL` because
branch-scoped QA overrides were missing for
`feature/admissions-communications-integration-qa` while shared
Production+Preview scopes still apply.

Resolution: added branch-scoped Preview env (URL, publishable, secret,
`ISSM_EXPECTED_SUPABASE_REF`, `NEXT_PUBLIC_ISSM_EXPECTED_SUPABASE_REF`)
pointing at QA `wfjfqrhrvfxhtehipnwv`. No application code change required.

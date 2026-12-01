# Supabase Auth email templates (ISSM branded)

**Do not apply these in production without authorized dashboard access.**

These HTML snippets brand Supabase Auth (GoTrue) invitation, recovery, and
related emails with the official ISSM logo. Auth emails are sent by **Supabase
Auth SMTP**, not by the application `EMAIL_PROVIDER` path.

## Why this is separate from app welcome mail

| Message | Sender | Purpose |
|---|---|---|
| Auth invite / recovery / magic link | Supabase Auth | Secure activation or password reset link only |
| ISSM staff welcome (app) | `EMAIL_PROVIDER` (Resend/SMTP) | Module/role orientation + login URL; **no** activation secrets |

Application welcome mail explicitly tells recipients to use the Auth message for
password setup. Do not paste welcome copy into Auth templates (avoids duplicate
“welcome” narratives).

## Prerequisites

1. Deploy so `https://<NEXT_PUBLIC_APP_URL>/email/issm-logo.png` is publicly
   reachable over HTTPS (no auth).
2. Confirm Auth SMTP is the mailbox you intend (not application SMTP alone).
3. Operator with Supabase project **Authentication → Email Templates** access.

## Required GoTrue variables (preserve exactly)

Supabase documents these template variables. Keep them intact:

| Variable | Used in |
|---|---|
| `{{ .ConfirmationURL }}` | Invite, confirm signup, magic link, email change |
| `{{ .Token }}` / `{{ .TokenHash }}` | OTP-style flows when enabled |
| `{{ .SiteURL }}` | Branding / fallback links |
| `{{ .Email }}` | Recipient display |
| `{{ .RedirectTo }}` | Where supported by the template |

Never remove `{{ .ConfirmationURL }}` from invite/recovery templates.

## Apply (authorized operators only)

1. Open Supabase Dashboard → Authentication → Email Templates.
2. For each template listed below, replace the HTML body with the matching file
   in this folder (update the logo `src` host if your production origin differs).
3. Send a test invite/recovery to an allowlisted QA mailbox.
4. Confirm activation links still land on `/auth/callback` → `/reset-password`.

## Files

- `invite.html` — Invite user (environment-agnostic logo placeholder)
- `recovery.html` — Reset password
- `magic_link.html` — Magic link (if enabled)
- `confirm_signup.html` — Confirm signup (if used)
- `production/invite.html` — Production-ready invite (logo host `https://one.issm.in`)
- `production/recovery.html` — Production-ready recovery

Logo URL placeholder in shared files:

`https://REPLACE_WITH_PUBLIC_APP_ORIGIN/email/issm-logo.png`

## Subjects (Supabase Auth → Email Templates)

Shared GoTrue invite templates cannot safely distinguish student vs staff accounts.
Use one branded activation subject for Auth invites:

- Invite: `Activate Your ISSM Account`
- Recovery: keep the existing reset-password subject

Do **not** copy QA localhost:3099 templates into Production.

- **Production invite** (`production/invite.html`): keep `{{ .ConfirmationURL }}` unless a
  verified invite defect requires TokenHash.
- **Production recovery** (`production/recovery.html`): use TokenHash →
  `{{ .SiteURL }}/auth/recover?token_hash={{ .TokenHash }}&type=recovery&redirect_to={{ .RedirectTo }}`
  then user confirms via POST `/auth/recover/confirm` (`verifyOtp` type=recovery). This is
  cross-browser safe (no PKCE verifier) and resists email-scanner GET prefetch.
  Apply only after `/auth/recover` is deployed.

## QA localhost recovery (`qa/recovery.html`)

On QA project `wfjfqrhrvfxhtehipnwv`, Auth `site_url` may point at a Vercel preview.
`{{ .ConfirmationURL }}` then verifies on that host and can redirect to
`http://localhost:3099/auth/callback?...` with an **implicit** `#access_token=…`
fragment. The server `/auth/callback` route cannot read URL fragments and only
accepts `?code=` (PKCE) or `?token_hash=&type=recovery`, so recovery fail-closes to
`/forgot-password?error=recovery_link_invalid`.

For local QA only, apply `qa/recovery.html`, which builds:

`http://localhost:3099/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=%2Freset-password%3Fmodule%3DACADEMICS`

Never apply `qa/recovery.html` to Production.

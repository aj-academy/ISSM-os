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

- `invite.html` — Invite user
- `recovery.html` — Reset password
- `magic_link.html` — Magic link (if enabled)
- `confirm_signup.html` — Confirm signup (if used)

Logo URL placeholder in files:

`https://REPLACE_WITH_PUBLIC_APP_ORIGIN/email/issm-logo.png`

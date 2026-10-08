# SMTP / Gmail email provider

ISSM supports two outbound email transports selected by server-only `EMAIL_PROVIDER`:

| Value | Transport |
|---|---|
| missing / `resend` | Resend API (default — existing deployments) |
| `smtp` | SMTP via nodemailer (Google Workspace / Gmail App Password or generic SMTP) |

Invalid values fail closed. The platform never silently switches to SMTP.

## Pipeline (unchanged)

Template → `admission_communication_jobs` → admissions-communication-worker → `sendCommunicationEmail` → selected provider → `admission_communication_attempts` → SENT / FAILED → Resend webhook only when using Resend.

## Local / Vercel env (SMTP example — placeholders only)

```bash
EMAIL_PROVIDER=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your-google-email
SMTP_PASSWORD=your-google-app-password
EMAIL_FROM=your-google-email
```

Never commit real App Passwords. Never use `NEXT_PUBLIC_*` for SMTP credentials.

## Delivery status

- SMTP accepted by the mail server → attempt **SENT** (provider accepted).
- Do **not** mark **DELIVERED** for SMTP unless a real delivery signal exists (Gmail SMTP does not provide Resend-style webhooks).
- Resend webhook → DELIVERED / BOUNCED behavior is unchanged when `EMAIL_PROVIDER=resend`.

## Live Gmail acceptance (manual)

1. Generate a Google App Password (do not paste it into chat, git, issues, or logs).
2. Set the SMTP env vars locally; restart the app.
3. Enqueue one QA Admissions communication job; run the communication worker.
4. Confirm attempt status SENT and inbox receipt.
5. Mirror the same vars on Vercel for staging/preview when ready.

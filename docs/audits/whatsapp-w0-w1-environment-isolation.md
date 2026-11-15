# WhatsApp W0/W1 — Environment isolation report

Date: 2026-11-11  
Branch: `feature/admissions-whatsapp-cloud-api-complete`  
Base: `origin/main` @ `d4e999b51212a75795825c02923f7ea827828721`  
Worktree: `D:\ISSM ADMISSION\ISSM-os-whatsapp-direct-qa`

## Project refs (host only)

| Role | Project ref | Verified how |
|------|-------------|--------------|
| Production | `ulfpefapjpglqrqbmgxp` | Source `.env.local` / prod bak hosts; identity guards in repo tests |
| QA (known) | `wfjfqrhrvfxhtehipnwv` | Present in `ISSM-os-premium-integration-qa/.env.local` host; e2e guards; docs |

## This worktree

- No `.env.local` in the WhatsApp worktree (intentional for W0/W1 offline safety).
- Therefore: **no migration apply**, **no DB writes**, **no worker invokes**, **no Meta calls** from this wave.

## Worker / webhook targeting

- GitHub Actions secrets `ADMISSIONS_APP_URL` and `CRON_SECRET` exist (names only; values not readable via API).
- Cannot prove from this session that `ADMISSIONS_APP_URL` points at a QA-only hostname. Treat worker targeting as **NOT VERIFIED** until an owner confirms the secret value host excludes production and uses QA.

## Isolation verdict

- Production and QA project refs are **distinct and still documented/used**.
- Runtime binding for this WhatsApp worktree is **not configured** → safe offline code only.
- **QA_ISOLATION: PARTIAL** — projects exist separately; this worktree is not bound to QA yet.
- **Migrations applied to QA: NO**

## Graph API version note

- Previous adapter pin `v19.0` is past Meta “Available Until” (2026-05-21).
- Meta changelog lists latest Graph as `v27.0`; WhatsApp message docs examples use `v26.0`.
- W1 defaults config / parser to **`v26.0`** with per-institution override via `config.graph_api_version`. No live Meta call executed to prove endpoint behaviour.

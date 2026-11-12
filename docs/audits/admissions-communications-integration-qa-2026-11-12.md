# Admissions communications integration QA branch

Local-only integration of five CI-green Draft PRs. **Do not push** until deployment
behavior and branch safety are explicitly reviewed.

## Source heads (ancestors of this branch)

| PR | Head |
|----|------|
| #321 Email | `020941c1163481f36d05cdda20e4471c5bb4d405` |
| #324 Website | `e83de9854189fa7cd7b7b4f949b47bd423482ade` |
| #325 WhatsApp | `795d06aed78dc68789250e7f3a1d6b5193578819` |
| #328 Meta Ads | `8dc9e5da1cfe40d3ad7b818d9a44ca153a72b2bd` |
| #329 Google Ads | `0c7a5caf98d133fcb217756ce9405893c1be794c` |

Base: `origin/main` @ `a0f20827`. Seeded from rehearsal `eee88aec` (preserved Email–WhatsApp
conflict resolutions), then fast-forward tip merges for Website / Meta / Email.

## Preserved conflict resolutions

- `worker.ts`: `wa:` recipients + manual email composer recipient ledger + custom content
- `lead-crm-workspace.tsx`: WhatsAppManualComposer + ManualEmailComposer
- `vercel-ignore-build.mjs` (+ test): email + website preview allowlists

## Verified locally

- Website grants migration present exactly once: `20261111120000_…grants.sql`
- Meta webhook adset/campaign regression present
- No duplicate migration version prefixes
- Typecheck / focused tests / production build PASS (safe local env; live-off)

## External blockers (not code)

- QA migrations not applied (Website grants, Email, WhatsApp)
- Free-plan backup/PITR unverified
- No live provider credentials / kill switches remain OFF

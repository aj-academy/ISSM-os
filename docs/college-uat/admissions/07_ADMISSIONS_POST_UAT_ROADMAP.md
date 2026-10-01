# ISSM Admissions — Post-UAT Roadmap

Intentionally deferred / future items. **No dates promised.**  
UAT failure ≠ roadmap request.

---

## Immediate After UAT

| Item | Notes |
|---|---|
| Close accepted P2 UX polish | From college issue register |
| Configuration hardening | Cycles, offerings, document packs, interview rounds, academic mappings for live programmes |
| Training reinforcement | Based on TRAINING / USAGE classifications |
| Production environment separation decision | DEV / UAT-STAGING / PRODUCTION |
| Real staff identity provisioning | Replace UAT-only accounts |

---

## Before Production — if required by college

| Item | Notes |
|---|---|
| Email / Resend live integration | Required only if college mandates outbound offer/email at go-live |
| Domain verification for email | Provider + DNS |
| Disable unused test accounts | Security checklist |
| Backup / restore drill | Production readiness §K |
| Confirm academic handover mappings for every live offering | Blocks student creation path if missing |

If college accepts in-app offer/confirm without email, Email may remain deferred past go-live.

---

## Post Go-Live

| Item | Notes |
|---|---|
| WhatsApp Cloud API | Templates, opt-in, operations monitoring |
| Meta Lead Ads verified live connection | After business verification |
| Google Ads Lead Forms verified live connection | |
| Google Sheets sync hardening | |
| Automation rules tuning | Channels exist; provider-dependent delivery |
| Reporting timezone (institution-local “Today”) | Currently UTC-day caveat |
| Hypercare defect burn-down | P1/P2 from live ops |

---

## Future Product Enhancement

| Item | Classification |
|---|---|
| Hot / Warm / Cold lead temperature | FUTURE FEATURE |
| Lead Score | FUTURE FEATURE |
| Vendor Portal | FUTURE FEATURE |
| Trash / Restore for CRM records | FUTURE FEATURE / DEFERRED |
| Global Audit console | FUTURE FEATURE |
| Dedicated Selection Queue page | FUTURE FEATURE (selection exists on application journey) |
| Advanced analytics beyond current report set | FUTURE FEATURE |
| Additional outbound automation | FUTURE FEATURE |
| Broader Marketing / Vendor staff UX | FUTURE FEATURE |

---

## Provider deferral summary

| Provider | Status |
|---|---|
| Email | DEFERRED — COLLEGE / PROVIDER INPUT REQUIRED |
| WhatsApp | DEFERRED — COLLEGE / PROVIDER INPUT REQUIRED |
| Meta | DEFERRED — COLLEGE / PROVIDER INPUT REQUIRED |
| Google | DEFERRED — COLLEGE / PROVIDER INPUT REQUIRED |
| Sheets | DEFERRED — COLLEGE / PROVIDER INPUT REQUIRED |

---

## Governance

1. Roadmap items enter backlog via CHANGE REQUEST / FUTURE FEATURE — not silent scope creep during UAT.
2. Admissions remains frozen for college UAT; post-UAT changes use normal branch/PR process.
3. Integrations never store credentials in git or UAT documentation.

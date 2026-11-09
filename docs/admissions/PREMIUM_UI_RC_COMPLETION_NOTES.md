# Premium Admissions UI — RC completion notes

Branch: `integration/admissions-premium-ui-qa` (PR #310).  
Environment for QA: `wfjfqrhrvfxhtehipnwv` only. Production `ulfpefapjpglqrqbmgxp` unchanged.

## Consolidation

| Source | Status on #310 |
|--------|----------------|
| PR #301 (main) | Merged into integration (auditable merge) |
| PR #305 Next 16.4.3 | Already on main → included |
| PRs #302–#309 heads | Ancestors of integration tip |
| PR #311 bounded table/sidebar scroll | Merged; shell conflict resolved (AdmissionsSidebar + #311 scroll classes) |

## Product checklist (evidence-based)

| Area | RC status |
|------|-----------|
| Command Center / Lead Desk / Lead Profile | Premium landed; secondary charts stream in parallel |
| Nav desktop/mobile | Premium cutover retained |
| My Work | Loader fixed (Gate 3); `work/loading.tsx` skeleton added |
| Duplicates / archive / eligibility / documents / applications / offers / confirmations / assessments / reports | Functional KEEP — no redesign |
| WhatsApp | See blockers below |
| Cross-institution RLS | Still blocked without Institution B fixtures |
| Production DB migrations for #301 | Separate owner release track |

## WhatsApp — what is ready vs blocked

**Ready (honest UX):**

- `wa.me` open + `WHATSAPP_OPENED` CRM event (not a send)
- In-app composer shell with draft body + optional attachment UI
- `getWhatsAppComposerCapability()` reflects Automation channel enabled + secrets (no secret leakage)
- Server `sendWhatsAppTemplate` for Automation workers when Meta credentials exist

**Externally blocked:**

- Meta Business Platform approval / phone_number_id / access_token for each institution
- Free-text Graph send from Lead Profile (intentionally not wired; Send stays unavailable)
- Full Storage-backed attachment delivery
- Integration Hub catalog entry `WHATSAPP_BUSINESS` remains Coming Soon

**Never:** treat `wa.me` as a delivered message; never send real WhatsApp traffic in QA without explicit owner authorization.

## Performance notes

Command Center already overlaps primary + secondary metric fetches (`dashboard-metrics.tsx`). Lead Profile now parallelizes timezone + WhatsApp capability with CRM satellite queries. Further P1 work needs measured traces on warm QA — not speculative rewrites.

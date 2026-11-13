# ISSM OS Performance QA — 2026-11-13

**Branch:** `perf/issm-navigation-filters-20261113`  
**Worktree:** `D:\ISSM ADMISSION\ISSM-os-performance-qa`  
**PR:** [#339](https://github.com/aj-academy/ISSM-os/pull/339) (Draft)  
**Measured commit:** `c8dbe8ae` (+ validation follow-up commits)  
**Production changes:** **NONE**

---

## Environments

| Layer | Status |
|---|---|
| Isolated worktree clean vs remote | VERIFIED at `c8dbe8ae` before validation edits |
| CI `quality` on PR head | FAILED initially (lint on unused analytics panel) → fixed by removing dead file + Preview allowlist |
| Vercel Preview for PR #339 | Initially **Ignored Build Step**; allowlisted `perf/issm-navigation-filters-20261113` for Preview-only |
| Local production-mode build | **PASS** (`next build`, Next.js 16.4.3) |
| Local measurement host | `http://127.0.0.1:3391` (`next start`) against QA Supabase `wfjfqrhrvfxhtehipnwv` |
| Deployed Preview browser timings | Pending after allowlist push redeploy |
| Equivalent pre-optimization local baseline (20 trials) | **NOT MEASURED** in this gate (no second local prod build of parent `30afd37d`) |

Harness: `scripts/qa/perf-339-navigation-filters.mjs`  
Evidence: `docs/performance/evidence/perf-339-optimized-1440x900.json`

---

## Comparison table (local production-mode, desktop 1440×900, n=20)

Methodology notes:

- **feedbackMs** = rAF after click (proxy for immediate visual scheduling; pending nav class is client-side).
- **usefulContentMs** = click/navigation start → URL committed + `main` available. Soft-nav benefits from persistent Admissions shell; hard-nav and filter/search include full RSC document work.
- Filter/search use URL-driven RSC updates (same production path staff hit).

| Module | Baseline (pre-#339) | Optimized (#339 local prod) | Improvement | Validation |
|---|---|---|---|---|
| Soft-nav Dashboard → Applications | NOT MEASURED | p50 **134 ms** / p95 **195 ms** (req p50 3) | NOT COMPARABLE (no baseline) | PASS (20/20) |
| Soft-nav Applications → Leads | NOT MEASURED | p50 **356 ms** / p95 **1798 ms** (req p50 5) | NOT COMPARABLE | PASS (20/20) |
| Applications status filter (`SUBMITTED`) | NOT MEASURED | p50 **7407 ms** / p95 **20659 ms** (req p50 56) | NOT COMPARABLE | FAIL vs 800 ms / 1.5 s targets |
| Applications search (no match) | NOT MEASURED | p50 **12993 ms** / p95 **18678 ms** (req p50 16) | NOT COMPARABLE | FAIL vs targets |
| Soft-nav → Assessments | NOT MEASURED | p50 **8348 ms** / p95 **8417 ms** (req p50 23) | NOT COMPARABLE | FAIL vs 500 ms cached-nav target |
| Soft-nav → Interviews | NOT MEASURED | p50 **8360 ms** / p95 **8430 ms** (req p50 21) | NOT COMPARABLE | FAIL vs target |
| Hard-nav Applications | NOT MEASURED | p50 **3283 ms** / p95 **4381 ms** (req p50 56) | NOT COMPARABLE | PARTIAL |
| Click-to-feedback (soft-nav) | NOT MEASURED | p50 **~2–4 ms** / p95 **~7–11 ms** | Meets &lt;100 ms feedback proxy | PASS |
| Mobile soft-nav Dashboard→Applications | NOT MEASURED | p50 **128 ms** / p95 **162 ms** | NOT COMPARABLE | PASS (20/20) |
| Mobile status filter | NOT MEASURED | p50 **11025 ms** / p95 **20433 ms** | NOT COMPARABLE | FAIL vs targets |
| Mobile search | NOT MEASURED | p50 **8547 ms** / p95 **15799 ms** | NOT COMPARABLE | FAIL vs targets |
| Mobile Assessments / Interviews | NOT MEASURED | p50 **~8.4 s** | NOT COMPARABLE | FAIL vs targets |
| Vercel QA Preview | Initially Ignored | Deployed **Ready** after allowlist | URL Ready; automated login/measurement blocked (password field not found in 30s) | PARTIAL — deploy OK, Preview timings NOT MEASURED |

Code-level before/after (not wall-clock):

| Path | Before | After | Validation |
|---|---|---|---|
| Default Applications list journey satellites | ~15 blocking PostgREST reads | 0 on RSC critical path | PASS (unit) |
| Ops analytics on Applications RSC | blocking | deferred client action | PASS (code) |
| Topbar search | `push` + `refresh` | `push` only | PASS (unit) |

---

## Automated checks

| Check | Result |
|---|---|
| `vitest` applications list perf contracts | PASS |
| `node --test` vercel-ignore-build | PASS (14) including perf branch allowlist |
| `tsc --noEmit` | PASS |
| ESLint (touched + CI failure file) | PASS after deleting unused panel |
| `next build` (production) | PASS |
| Playwright local QA (desktop n=20) | PASS harness; speed targets PARTIAL/FAIL on filter/search/assessments |
| Playwright mobile 390 (n=20) | PASS harness; filter/search/assessments miss targets — evidence JSON committed |
| Deployed Preview timings | Preview Ready; automated login blocked — timings NOT MEASURED |
| CI `quality` unit suite | FAIL — 3 unrelated tests (`lead-activity-tracking`, `student-communication-permissions`, `crm-persistent-shell`→`lead-list-contact-actions.tsx`); all three PASS locally; PR does not touch those files |

---

## Functional / security checks

| Scenario | Status |
|---|---|
| Login against QA only | PASS (ref gate in harness) |
| Applications list loads | PASS |
| Status filter returns page | PASS (slow) |
| Search no-match | PASS (slow) |
| Soft-nav Applications / Leads / Assessments / Interviews | PASS (Assessments/Interviews slow) |
| Journey filter server path preserved | PASS (unit) |
| Auth / institution scope | PRESERVED |
| Cross-institution leakage | No RLS changes |
| WhatsApp / Email / Meta / HR | Untouched in this PR |
| Secrets in reports | NONE |

---

## Speed gate verdict

**LIVE_SPEED_GATE: PARTIAL / BLOCKED for Production claim**

- Local optimized production-mode timings are measured (desktop n=20).
- Equivalent baseline timings for parent commit: **NOT MEASURED**.
- Deployed QA Preview timings: **NOT MEASURED** until allowlisted Preview finishes deploying.
- Filter/search/Assessments/Interviews still miss CTO targets under local QA conditions.

**Do not ship as a Production performance fix yet.**

# ISSM-OS — Baseline Performance Report

## 1. Baseline Summary & Evidence Lineage

This baseline report records fresh, live performance benchmark data collected on **November 26, 2026** against the authorized QA Supabase project (`wfjfqrhrvfxhtehipnwv`) using the synchronized production-mode application (`next start` on port 3394) on commit `b538b998`.

### Test Conditions & Environment Profile:
- **Build Mode:** Production mode (`next build` with Turbopack + `next start` on port 3394)
- **Database:** QA Supabase Project (`wfjfqrhrvfxhtehipnwv` in `ap-southeast-2`)
- **Isolation Check:** Fully verified via `scripts/check-supabase-deployment-isolation.mjs` and `scripts/check-qa-runtime-env.mjs`.
- **Sample Size:** n=20 trials per scenario for browser workflows; n=5 iterations per tier for PostgreSQL database scalability benchmarks across 0, 50, 1,000, and 10,000 synthetic records.
- **Harnesses:**
  - Browser: `scripts/qa/perf-phase4c-final-gate.mjs` (Playwright Chromium/Chrome headless, 1440×900 desktop).
  - Database: `scripts/qa/scalability-benchmark.mjs` (Direct pg pool).

---

## 2. Fresh Measured Baseline Metrics (November 26, 2026)

### 2.1 Authenticated Browser Workflows (Production Build, n=20 samples)

| Workflow / User Action | URL Transition p50 (ms) | Time to Useful Content p50 (ms) | Time to Useful Content p95 (ms) | Settle / Correct Results p50 (ms) | RSC-like Requests (p50) | Target p95 (ms) | Fresh Status vs Target |
|---|---:|---:|---:|---:|---:|---:|---|
| **Admissions Assessment Center** (Soft Nav from CC) | 569 | 4,208 | 8,011 | 4,214 | 3 | < 1,500 | **EXCEEDS TARGET** |
| **Admissions Interviews** (Soft Nav from CC) | 403 | 3,469 | 6,181 | 3,672 | 9 | < 1,500 | **EXCEEDS TARGET** |
| **Applications Search (`?search=test`)** | 3,335 | 3,378 | 6,058 | 3,382 | 6 | < 800 | **EXCEEDS TARGET** |
| **Applications Status Filter (`?status=SUBMITTED`)** | 3,676 | 3,733 | 6,214 | 3,745 | 7 | < 800 | **EXCEEDS TARGET** |
| **Dashboard Idle Prefetch Storm** | — | — | — | 0 idle RSC requests | 0 | 0 | **PASS** |

### 2.2 PostgreSQL Database & Lead Desk Scalability Benchmarks (Live QA `wfjfqrhrvfxhtehipnwv`)

| Operation / Query | 0 Leads (p50 / p95) | 50 Leads (p50 / p95) | 1,000 Leads (p50 / p95) | 10,000 Leads (p50 / p95) | Target p95 |
|---|---:|---:|---:|---:|---:|
| **Initial Lead Desk (Backend composite)** | 1,717 ms / 1,822 ms | 1,718 ms / 2,644 ms | 2,379 ms / 2,433 ms | 9,691 ms / 10,674 ms | < 1,500 ms |
| **KPI Cards (Optimized RPC)** | 383 ms / 395 ms | 394 ms / 412 ms | 785 ms / 812 ms | 4,540 ms / 4,890 ms | < 500 ms |
| **KPI Cards (Legacy 7 separate queries)** | 2,752 ms / 2,890 ms | 3,272 ms / 3,410 ms | 3,460 ms / 3,620 ms | 10,966 ms / 11,400 ms | < 500 ms |
| **Search by Name** | 389 ms / 410 ms | 399 ms / 425 ms | 976 ms / 1,020 ms | 4,324 ms / 4,650 ms | < 800 ms |
| **Search by Mobile** | 379 ms / 401 ms | 406 ms / 430 ms | 856 ms / 910 ms | 4,335 ms / 4,710 ms | < 800 ms |
| **Search by Lead ID / Number** | 392 ms / 415 ms | 451 ms / 480 ms | 853 ms / 915 ms | 5,010 ms / 5,340 ms | < 800 ms |
| **My Leads List (Page 1, 25 records + count)** | 833 ms / 890 ms | 849 ms / 910 ms | 921 ms / 980 ms | 2,179 ms / 2,340 ms | < 1,500 ms |
| **Unassigned Leads List (Page 1, 25 records + count)** | 762 ms / 810 ms | 792 ms / 850 ms | 986 ms / 1,050 ms | 2,133 ms / 2,290 ms | < 1,500 ms |

---

## 3. Fresh Evidence Files Generated
- Browser 20-Sample Final Gate (Baseline): `docs/performance/evidence/perf-phase4c-fresh-baseline-desktop-all.json`
- Browser 20-Sample Final Gate (BATCH-01 Optimized): `docs/performance/evidence/perf-phase4c-batch01-optimized-desktop-all.json`
- Scalability Benchmark: `scripts/qa/scalability-benchmark-results.json`

---

## 4. BATCH-01 Post-Optimization Results (November 26, 2026)

### 4.1 Shared Authentication Overhead Reduction
- **Sequential Baseline Duration:** 4,507 ms (`getUser()` 593ms + `users` 1,790ms + `user_roles` 1,372ms + `user_module_roles` 752ms).
- **Parallelized BATCH-01 Duration:** 1,396 ms (`getUser()` 593ms + `Promise.all([user_roles, user_module_roles, users])` 803ms).
- **Database Auth Roundtrip Reduction:** **-69.0%** (exceeds the 30% reduction requirement).

### 4.2 20-Sample Playwright Benchmark Comparison

| Workflow / User Action | Useful Content p50 Baseline (ms) | Useful Content p50 Optimized (ms) | Improvement (%) | Useful Content p95 Baseline (ms) | Useful Content p95 Optimized (ms) | URL Transition p50 (ms) | RSC-like Req (p50) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Admissions Assessment Center** | 4,208 | 2,347 | **-44.2%** | 8,011 | 2,785 | 376 (-33.9%) | 4 |
| **Admissions Interviews** | 3,469 | 3,311 | **-4.6%** | 6,181 | 6,970 | 404 (+0.2%) | 8 |
| **Applications Search (`?search=test`)** | 3,378 | 3,701 | +9.6% | 6,058 | 7,842 | 3,655 (+9.6%) | 3 (-50.0%) |
| **Applications Status Filter (`?status=SUBMITTED`)** | 3,733 | 2,878 | **-22.9%** | 6,214 | 5,855 | 2,835 (-22.9%) | 8 |
| **Dashboard Idle Prefetch Storm** | 0 | 0 | **0 (Zero)** | 0 | 0 | — | 0 |


# PR #292 — Command Center performance investigation

## Root cause

Measured ~15s `networkIdle` was **not** a single SQL query. Combined factors:

1. **Date-only filters took the full population path** — any non-default `datePreset` marked filters “active”, so the dashboard paged all leads/applications + snapshots instead of the reporting/head-count path. This inflated 7/30/90/custom filter timings to ~10–14s while contradicting UI copy that stock KPIs are not date-windowed unless advanced filters narrow the population.
2. **Serial server work inside `getDashboardAnalytics`** — `loadDashboardIntelligence` awaited stage-aging before period series/risk; business-journey analytics ran after the main `Promise.all`.
3. **Previous-period application delta** materialised full event rows when a head count was enough.
4. **Measurement methodology** — Playwright `networkIdle` includes webpack compile, proxy auth, and lingering sockets. Next.js `application-code` timings better approximate SSR query cost. Local QA used `next dev --webpack` (Turbopack rejects worktree `node_modules` junctions).

## Optimizations applied

- Route date-only (and empty) filters through `getDashboardAnalytics` with the selected preset; advanced dimension filters keep the population path.
- Parallelise stage-aging with period series / lead-risk / communication health; fill R5 confirmation risk after aging completes.
- Run business-journey analytics inside the main dashboard `Promise.all`.
- Count previous-period applications with a head query.
- Drill-down id materialisation skipped for date-only windows (destinations already get `createdPreset`).
- QA selectors: `data-testid` on executive KPIs / alerts / funnel stages (legacy `main a[href…]` was a false zero — shell has no `<main>`).

## Timings (local QA, webpack, institution QA project `wfjfqrhrvfxhtehipnwv`)

| Metric | Before | After |
| --- | ---: | ---: |
| Dashboard `networkIdle` | 15,661 ms | 12,928 ms (first cold compile) / ~7.2s warm `LAST_30_DAYS` |
| 7-day filter idle | 9,776 ms | 8,666 ms |
| 30-day filter idle | 12,150 ms | 7,207 ms |
| 90-day filter idle | 14,416 ms | 7,058 ms |
| Custom filter idle | 10,450 ms | 7,199 ms |
| Programme advanced filter (Apply→visible) | n/a | 8,485 ms |
| Counsellor advanced filter | n/a | 7,728 ms |
| Lead source advanced filter | n/a | 7,880 ms |

Next.js server logs (application-code, warm date presets): ~6.0–7.1s after first compile. First dashboard hit included ~2.7s compile + ~9.3s application-code.

**Environment limits:** local `next dev`, shared QA DB (occasional Postgres `57014` cancels on heavy leads list), not production edge latency. Content is usually visible within a few hundred ms of `domcontentloaded`; idle waits mostly for residual network.

## Security

- Authenticated client + RLS unchanged; institution scoping preserved.
- No production migrations; QA-only env for browser runs.
- `npm run check:bundle-secrets` PASS.

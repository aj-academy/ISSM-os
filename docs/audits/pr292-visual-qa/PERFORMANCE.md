# PR #292 — Command Center performance stabilization

## Architecture changes

1. **Progressive load** — `getDashboardPrimaryAnalytics` (stock KPIs, queues, process queue/funnel, period Executive KPI **counts**) streams first via Suspense. `getDashboardSecondaryAnalytics` (growth series, stage aging, three performance reports) starts in parallel and fills charts without blocking the primary await.
2. **Advanced-filter SQL pushdown** — programme / counsellor / source / status / cycle / date constraints are applied in PostgREST before paging; `applyCommandCenterPopulation` remains the semantic safety net.
3. **Leads 57014 mitigation** — list exact counts use id-only head queries (no joined embeds); `countLeadQueues` uses seven head counts instead of seven `listLeads` joined selects.

## Query map (date-only)

| Wave | Work | Blocks primary paint? |
| --- | --- | --- |
| Primary | ~21 head counts ∥ business-journey app pages+snapshots ∥ period head counts + lead risk | Yes |
| Secondary (parallel promise) | Stage aging + growth timestamps ∥ programme/source/counsellor reports | No (Suspense) |
| Advanced filters | SQL-narrowed lead/app pages + snapshots + in-memory metrics | Yes (single path) |

## Measured timings (local `next dev --webpack`, QA `wfjfqrhrvfxhtehipnwv`)

### Before this stabilization pass (from prior evidence)

| Metric | Value |
| --- | ---: |
| Default networkIdle | 12,928 ms |
| Warm 30d networkIdle | 7,207 ms |
| Date-preset application-code | ~6.0–7.1 s |
| Advanced programme / counsellor / source | 8,485 / 7,728 / 7,880 ms |

### After (warm median / server logs)

| Metric | Playwright | Next application-code |
| --- | ---: | ---: |
| Warm 30d median TTFB | 5,595 ms | — |
| Warm 30d median networkIdle | 10,825 ms | ~9.6 s (range 8.8–12.2 s) |
| Filter 7d / 30d / 90d idle | 14,425 / 9,983 / 9,249 ms | 13.4 / 8.8 / 8.2 s |
| Advanced programme / counsellor / source | 8,551 / 6,397 / 6,828 ms | 7.8 / 5.9 / 6.2 s |
| Leads list (post KPI drill) | — | ~6.0 s (was ~16 s under load) |

**Environment limits:** remote QA Supabase RTT, webpack SSR (no Turbopack in worktree), Playwright `networkIdle` includes residual sockets. Streaming improves first-byte/KPI availability; full request wall-clock still includes secondary completion. Targets of 2–3 s primary / 3 s date filters are **not** met under this environment.

## PostgreSQL 57014

**Cause:** statement cancellation / timeout under concurrent load. Previously amplified by `countLeadQueues` → 7× `listLeads` with `select(JOIN, { count: "exact" })`.

**Mitigation:** id-only counts + head-only queue totals. Residual 57014 can still appear when the joined page select races with a heavy dashboard refresh; not eliminated entirely. No production timeout/setting changes; no paid features.

## Correctness / security

- Period Executive KPIs use the same event-date count windows (`submitted_at` OR coalesce, `confirmed_at`, lead `created_at`).
- Stock vs period labelling unchanged; RLS + institution scoping unchanged; soft-deleted leads excluded.
- Failures surface as unavailable / error states, not fabricated zeros.

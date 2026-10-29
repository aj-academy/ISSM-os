# PR #292 — Command Center performance stabilization

## Architecture changes

1. **Progressive load** — `getDashboardPrimaryAnalytics` streams stock KPIs, today's queues, and period Executive KPI counts first. Business Journey (full application paging + snapshots), growth series, stage aging, and the three performance reports load via `getDashboardSecondaryAnalytics` under Suspense.
2. **Business Journey off primary path** — primary uses head-count inventory (leads / non-draft applications / confirmed) plus an empty deferred BJ placeholder. Funnel, process queue, active-in-journey, and ready-to-confirm render from the secondary stream with exact snapshot semantics.
3. **Advanced-filter SQL pushdown** — programme / counsellor / source / status / cycle / date constraints are applied in PostgREST before paging; `applyCommandCenterPopulation` remains the semantic safety net. Lead-owned filters (source / counsellor / vendor / lead status / unassigned) load applications by converted ids after the lead query (issue #296) so source filters do not page the full application table.
4. **Leads 57014 mitigation** — list exact counts use id-only head queries (no joined embeds); `countLeadQueues` uses seven head counts instead of seven `listLeads` joined selects.

## Query map (date-only)

| Wave | Work | Blocks primary paint? |
| --- | --- | --- |
| Primary | ~22 head counts ∥ period Executive KPI head counts + lead risk (sans pending_confirmation) | Yes |
| Secondary (parallel promise) | Business Journey app pages+snapshots ∥ stage aging + growth ∥ programme/source/counsellor reports | No (Suspense) |
| Advanced filters | SQL-narrowed lead/app pages + snapshots + in-memory metrics | Yes (single path) |

## Measured timings — production-like (`next build` + `next start`, QA `wfjfqrhrvfxhtehipnwv`)

### Before (webpack `next dev` evidence, prior stabilize pass)

| Metric | Value |
| --- | ---: |
| Warm 30d median networkIdle | 10,825 ms |
| Filter 7d idle | 14,425 ms |
| Advanced programme / counsellor / source | 8,551 / 6,397 / 6,828 ms |

### After this pass (warm production-like medians)

| Metric | Playwright |
| --- | ---: |
| Warm 30d median TTFB | 4,899 ms |
| Warm 30d median KPI visible | 6,666 ms |
| Warm 30d median interactive | 6,676 ms |
| Warm 30d median secondary visible | 6,695 ms |
| Warm 30d median networkIdle | 7,892 ms |
| Filter 7d / 30d / 90d KPI | 5,749 / 10,647 / 8,457 ms |
| Filter 7d / 30d / 90d idle | 7,358 / 11,571 / 10,696 ms |
| Advanced programme / counsellor / source | 5,078 / 5,717 / 11,706 ms |

**7-day filter:** prior webpack idle ~14.4 s was not reproduced under production-like warm conditions (idle **7.4 s**, KPI **5.7 s**). The earlier regression was consistent with cold webpack / methodology / concurrency, not a lasting SQL regression after BJ deferral.

**Environment limits:** remote QA Supabase RTT dominates TTFB. KPI and secondary often finish within tens of ms of each other because secondary starts in parallel with primary; primary no longer awaits BJ population scans. Prefer KPI visible / TTFB over networkIdle. Target of 2–3 s primary KPI is not met under this remote-QA environment.

## PostgreSQL 57014

**Cause:** statement cancellation / timeout under concurrent load. Previously amplified by `countLeadQueues` → 7× `listLeads` with `select(JOIN, { count: "exact" })`.

**Mitigation:** id-only counts + head-only queue totals. Residual 57014 can still appear when the joined page select races with a heavy dashboard refresh; not eliminated entirely. No production timeout/setting changes; no paid features.

**Concurrent QA (production-like):** simultaneous dashboard + leads navigation returned HTTP 200 / 200 in ~12.6 s with **zero** captured 57014 / statement-cancel markers in response bodies (`docs/audits/pr292-visual-qa/perf-concurrent-57014.json`). Severity of residual risk under heavier load remains medium/low and documented, not silently ignored.

## Correctness / security

- Period Executive KPIs use the same event-date count windows (`submitted_at` OR coalesce, `confirmed_at`, lead `created_at`).
- Journey-derived metrics (active in journey, ready to confirm, funnel, process queue, seat health) keep exact snapshot meanings on the secondary path.
- Stock vs period labelling unchanged; RLS + institution scoping unchanged; soft-deleted leads excluded.
- Failures surface as unavailable / error states, not fabricated zeros.
- Production project `ulfpefapjpglqrqbmgxp` untouched; QA only.

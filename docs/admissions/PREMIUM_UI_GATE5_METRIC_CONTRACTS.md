# Gate 5 — Command Center metric contracts

Authoritative sources (do not alter formulas to force UI matches):

| Metric | Source | Numerator | Denominator | Date scope | Institution | Employee |
|--------|--------|-----------|-------------|------------|-------------|---------|
| Active / open leads (stock) | `command-center-population` / OPEN_LEAD_STATUSES | Count leads in `NEW`,`CONTACTED`,`FOLLOW_UP`,`QUALIFIED` with `deleted_at` null | — (stock count) | Current stock (not period window unless filters narrow population) | Session institution | Optional counsellor filter |
| Submitted applications (period) | `dashboard-intelligence` / population period activity | Apps whose coalesced submit/create event falls in selected civil window | — | Selected Command Center date range | Session institution | Via population filters |
| Confirmed admissions (period) | Same + confirmation event timestamps | Confirmation events in window | — | Selected date range | Session institution | Optional |
| Lead→Application conversion (stock ratio) | Command Center KPI chrome | Applications count | Total leads (stock) | Stock ratio — **not** a closed cohort; UI warns may exceed 100% | Session institution | Optional |
| Funnel transitions | Business journey funnel stages | Stage reached counts through R5 | Stage ÷ applications (first); stage ÷ previous stage | Funnel inventory / filters | Session institution | Optional |
| Current overdue follow-ups | Stock KPI + counsellor rows | Open leads with `nextFollowUpAt` &lt; today start in OPEN statuses | — | Current stock | Session institution | Per-counsellor rollups |
| Employee-specific counts | Counsellor performance table / reporting | Leads, follow-ups, confirmed per staff user | Lead→admission % uses confirmed ÷ my leads | Report/CC filters | Session institution | Row = staff user |
| Source attribution | Lead sources + Source Intelligence | First / latest / closing source fields on lead | Closing conversions for confirmed | Lead lifetime + filters | Session institution | N/A |
| First / Latest / Closing Source | `lead-sources` + CC SourceConversionChart | Attribution ids on lead | Closing source conversions among confirmed | Lead record | Session institution | N/A |

## QA records available today (no fixture inserts)

- Active leads: 4 (2 NEW, 2 CONVERTED) — institution `6131c818-…`
- SUBMITTED applications: 4
- Follow-ups / CRM tasks: **0** → overdue follow-up and My Work metric checks **BLOCKED** until My Work fixtures approved
- Confirmed admissions in period: depends on confirmation timestamps; may be 0 in QA — document UI zeros honestly

## Executable without DB mutation

- Unit contract tests: `tests/unit/admissions.gate5-metric-contracts.test.ts`, existing `admissions.command-center-premium.test.ts`
- Authenticated Manager Command Center load (Gate 2–4 evidence): stock vs period labels present
- Compare UI Active/Submitted counts to SQL counts of OPEN leads and SUBMITTED apps for institution (read-only)

## Additional fixtures needed for remaining checks

1. Overdue follow-up rows (Gate 5 My Work plan covers)
2. At least one CONFIRMED admission with dated confirmation event in-window
3. Multi-source first/latest/closing on one active lead
4. Second counsellor with assigned leads for employee-scope deltas

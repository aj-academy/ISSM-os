# Prompt 05 — Command Center Audit

| Section | Classification | Notes |
| --- | --- | --- |
| Header / refresh / primary CTA | REDESIGN | Compact premium header; short priority subtitle |
| Command Center filters panel | KEEP | Existing URL semantics; no Prompt 04 dependency |
| Period intelligence error / filter empty | KEEP | Fail-soft; never treat errors as zeros |
| Executive period KPIs | REDESIGN | Four real cards; replaced placeholder “Target achievement” with overdue follow-ups stock KPI |
| Pipeline inventory MetricCards | REDESIGN | Responsive 2–5 column grid |
| Needs Attention / Action Center | REDESIGN | Moved earlier; View queue CTA; urgent badge (not colour-only) |
| Lead Risk Monitor | COMBINE | Nested under Needs Attention |
| Admissions funnel | REDESIGN | Premium stage cards; vertical mobile list |
| Process queue | KEEP | Side column with round workload |
| Team performance | REDESIGN | Presentation polish; gated by team/manager/admin |
| Source / programme charts | REDESIGN | Two-column desktop; primary source attribution preserved |
| Growth trend / stage aging / objectives / comms | COLLAPSE | Advanced analytics `<details>` |
| Progressive secondary slot | KEEP | Split primary/secondary loaders unchanged |

## Loaders preserved (no query changes)

- `getCommandCenterPrimaryMetrics` / `getCommandCenterSecondaryMetrics`
- `getDashboardPrimaryAnalytics` / `getDashboardSecondaryAnalytics`
- `getBusinessJourneyDashboardAnalytics`
- `command-center-filters.ts` / `command-center-population.ts`

## Filter integration

Prompt 04 (#306) not adopted — sibling PR from #303; existing `CommandCenterFiltersPanel` retained.

# Admissions Command Center — Metric Definitions

Institution isolation: every query uses the authenticated session `institution_id` and RLS. Soft-deleted leads (`deleted_at IS NOT NULL`) are excluded from lead KPIs, source performance, programme performance and growth trends.

## Metric kinds

| Kind | Meaning |
|------|---------|
| **stock** | Current pipeline inventory (not limited by the selected date window unless advanced filters rebuild the population). |
| **period** | Activity whose **event date** falls in the selected range. |
| **cohort** | Outcomes for a fixed starting population (not used for mixed stock ratios). |

Default date preset: `LAST_30_DAYS` (institution timezone). Advanced filters can narrow further; when any non-default filter is active, lead/application populations are intersected server-side.

---

## Executive KPIs (period)

| Metric | Source | Date field | Notes |
|--------|--------|------------|-------|
| New leads | `admission_leads` | `created_at` | Excludes deleted. Prior-period delta uses the previous equal-length window. |
| Submitted applications | `admission_applications` | `submitted_at` else `created_at` | Same coalescing as MIS reports. |
| Confirmed admissions | `admission_confirmations` where `status=CONFIRMED` | `confirmed_at` | Period activity, not all-time inventory. |
| Target achievement | — | — | **Unavailable** until an admissions target config exists. Seat capacity remains the capacity signal. |

Drill-down: leads list / applications / confirmed list with active Command Center filters preserved where supported.

---

## Pipeline inventory (stock)

| Metric | Source | Notes |
|--------|--------|-------|
| Total / active leads | `admission_leads` (`deleted_at` null) | Stock. |
| Applications | Business-journey overview from application snapshots | Stock of applications in scope. |
| Active in journey / Ready to confirm / Confirmed | Business-journey helpers | Current state, not date-windowed. |
| Unassigned leads | Open statuses + null assignee | Stock operational queue. |

---

## Admissions Growth Trend (period)

Three independent series:

1. New leads — `admission_leads.created_at`
2. Submitted applications — `submitted_at ?? created_at`
3. Confirmed admissions — `confirmed_at`

Granularity: daily (≤14 days), weekly (≤90), monthly (longer). Zero-filled buckets. **Not** a cohort conversion chart — do not divide series into each other as a true conversion rate.

---

## Today's Action Center (stock / today)

| Card | Definition |
|------|------------|
| Follow-ups today | Open leads with `next_follow_up_at` in institution today |
| Overdue follow-ups | Open leads with `next_follow_up_at` before today |
| Unassigned leads | Open + unassigned |
| Open tasks | CRM tasks OPEN/IN_PROGRESS |
| Calls due today | OPEN CALL follow-ups due today |

### Lead Risk Monitor

| Alert | Concrete condition |
|-------|--------------------|
| Unassigned open leads | Open status + null assignee |
| Overdue follow-ups | Open + `next_follow_up_at` < today |
| Awaiting first contact | `status=NEW` and `created_at` older than 3 days (no invented first-contact timestamp) |
| Urgent pending admission actions | Applications currently pending in R5 Confirmation process queue |

Archived/deleted leads are excluded via `deleted_at`.

---

## Five-round funnel vs Process queue

| View | Semantics |
|------|-----------|
| Funnel | **Reached-stage** counts (ever reached) from business-journey snapshots |
| Process queue | **Current pending** workload per round |

Do not conflate the two.

---

## Bottleneck & Stage Aging

Aging clock for an applicant currently pending in a process-queue stage:

> Days since `submitted_at` (else `created_at`)

**Not** true stage-entry age — `admission_journey_stage_events` only stores R2–R4 waive/reopen actions. Buckets: 0–2 / 3–7 / 8+ days.

---

## Lead source performance (period)

Primary-source attribution: `primary_source_id` → catalogue code, else legacy `source`. One lead counted once. Deleted leads excluded. Date field: lead `created_at`. Applications/confirmations attributed through that lead’s `converted_application_id`.

---

## Team / counsellor performance (period)

Assigned leads = assignment events in range ∪ current-owner leads created in range (see `reporting/metrics.ts`). Confirmations attributed only through those leads’ converted applications. **Team confirmation totals can be lower than all-time confirmed inventory** — that is expected.

---

## Programme performance (period)

Leads with `programme_id` created in range (`deleted_at` null). Confirmations via converted applications.

---

## Admissions objectives / targets

No enrollment target configuration table exists. UI shows empty state. Seat capacity (`admission_program_offerings.seat_capacity`) remains the capacity health signal.

Stock ratios such as “apps ÷ active leads” may exceed 100% when applications outnumber currently active leads (deleted leads, multi-app, or historical apps vs current lead stock). They are labeled as inventory ratios, not cohort conversion.

---

## Communication automation health (optional)

Email jobs in `admission_communication_jobs`: PENDING count and FAILED in last 7 days. These are **queue states**, not delivery receipts. WhatsApp delivery analytics are omitted until delivery tracking is implemented.

---

## Screenshot discrepancy findings (verified in code)

| Observation | Cause |
|-------------|--------|
| Total leads 18 vs source chart ~66 | Stock KPI = all-time active leads; source chart = period leads (and previously included soft-deleted leads). Source report now excludes `deleted_at`. Labels distinguish stock vs period. |
| Lead→Application 166.7% | Stock ratio `applications / totalLeads` (30/18). Not a closed cohort. UI now labels inventory ratios and does not present them as true conversion. |
| Overall confirmations 4 vs team 2 | Overall = all-time confirmed inventory; team = period-attributed confirmations via assigned leads in the date window. |

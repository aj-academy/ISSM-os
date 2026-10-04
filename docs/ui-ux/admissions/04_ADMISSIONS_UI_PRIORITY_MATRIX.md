# ISSM Admissions — UI Priority Matrix

| Field | Value |
|---|---|
| Scope | Frontend polish recommendations only |
| UI-P0 | Broken / unusable |
| UI-P1 | Must improve before premium college demo |
| UI-P2 | Premium polish |
| UI-P3 | Post-UAT enhancement |

Impact: HIGH / MED · Effort: S/M/L · Risk: LOW/MED/HIGH

---

## Matrix

| ID | Screen | Issue | Priority | Impact | Effort | Risk | Frontend Only | Backend Needed | Demo Critical | Recommended Action |
|---|---|---|---|---|---|---|---|---|---|---|
| UI-01 | Global | Dual chrome (Admissions UI vs shadcn Card) | UI-P1 | HIGH | L | MED | YES | NO | YES | Enforce design system; migrate page chrome |
| UI-02 | Global | PageHeader title hierarchy too weak (15px) | UI-P1 | HIGH | S | LOW | YES | NO | YES | Increase default title scale; optional compact |
| UI-03 | Loading | Route loading is plain text | UI-P1 | HIGH | M | LOW | YES | NO | YES | Skeleton layouts for admissions loading |
| UI-04 | Error | Shared ErrorState lacks Retry; mixed Card errors | UI-P1 | MED | S | LOW | YES | NO | YES | Unify + add Retry/alternate actions |
| UI-05 | Dashboard | Multiple equal header CTAs | UI-P1 | HIGH | S | LOW | YES | NO | YES | One primary CTA by role |
| UI-06 | Dashboard | KPI/card overload on Admin/Manager | UI-P2 | MED | M | LOW | YES | NO | YES | Elevate Today/Overdue; demote secondary KPIs |
| UI-07 | Lead Desk | Create/error still Card-based | UI-P1 | MED | M | LOW | YES | NO | YES | Migrate to SectionCard / Empty / Error |
| UI-08 | Lead Desk | No sticky table header / weak row hover | UI-P2 | MED | S | LOW | YES | NO | NO | DataTable standard upgrade |
| UI-09 | Lead Drawer | No sticky next-action footer | UI-P1 | HIGH | S | LOW | YES | NO | YES | Add drawer footer actions slot |
| UI-10 | Applications | Missing AdmissionsPageHeader | UI-P1 | HIGH | S | LOW | YES | NO | YES | Adopt standard header + primary CTA |
| UI-11 | Applications | Create/error Card chrome | UI-P1 | MED | M | LOW | YES | NO | YES | Migrate chrome |
| UI-12 | Documents | Panel Card aesthetic vs journey chrome | UI-P1 | MED | M | LOW | YES | NO | YES | SectionCard checklist + progress emphasis |
| UI-13 | Application | Stage panels visual inconsistency | UI-P2 | MED | L | LOW | YES | NO | YES | Align Eligibility→Handover panels |
| UI-14 | Lifecycle | Horizontal stepper overflow affordance | UI-P2 | LOW | S | LOW | YES | NO | YES | Scroll hint / fade |
| UI-15 | Reports | 14 numbered report pills overload | UI-P1 | HIGH | M | LOW | YES | NO | YES | Grouped report nav; default Funnel |
| UI-16 | Reports | Export/print dominate vs insight | UI-P2 | MED | S | LOW | YES | NO | YES | Demote exports to secondary |
| UI-17 | Reports | No lightweight visual for funnel bars beyond tables | UI-P3 | MED | M | MED | YES* | NO | NO | Optional CSS/SVG only; no new backend |
| UI-18 | Team | Admin Card look | UI-P2 | MED | M | LOW | YES | NO | NO | Design-system migration |
| UI-19 | Settings | Dense Card masters UI | UI-P2 | MED | M | LOW | YES | NO | NO | Section IA + chrome |
| UI-20 | Work/Calls | Header/chrome less consistent than Lead Desk | UI-P2 | MED | S | LOW | YES | NO | YES | Align headers/filters |
| UI-21 | Filters | No global active-filter chip summary | UI-P2 | MED | M | LOW | YES | NO | NO | Add clear-all summary pattern |
| UI-22 | Badges | 10px badges hard to scan in demos | UI-P2 | LOW | S | LOW | YES | NO | YES | Bump to ~11px; keep tones |
| UI-23 | Empty | Some legacy “card empty” paths | UI-P2 | MED | S | LOW | YES | NO | YES | Ensure AdmissionsEmptyState everywhere |
| UI-24 | Integrations | Deferred providers look incomplete | UI-P2 | MED | S | LOW | YES | NO | YES | Premium deferred empty copy |
| UI-25 | Automation | Same as Integrations | UI-P2 | MED | S | LOW | YES | NO | YES | Premium deferred empty copy |
| UI-26 | Handover | Success climax understated | UI-P1 | HIGH | S | LOW | YES | NO | YES | Clear success checklist presentation |
| UI-27 | Communication | Hollow without providers | UI-P2 | LOW | S | LOW | YES | DEFER | NO | Honest empty + history from jobs |
| UI-28 | Nav | Long Admin nav (honest but heavy) | UI-P3 | LOW | M | MED | YES | NO | NO | Optional collapse groups only |
| UI-29 | A11y | Micro-type contrast on amber/muted | UI-P2 | MED | S | LOW | YES | NO | NO | Contrast pass |
| UI-30 | Forms | Uppercase micro-labels inconsistent sizing | UI-P3 | LOW | S | LOW | YES | NO | NO | Standardize label class |
| UI-31 | Application | Crowded header meta (role, cycle, dates) | UI-P2 | LOW | S | LOW | YES | NO | YES | Progressive disclosure of meta |
| UI-32 | Global | Inter-only generic SaaS feel | UI-P3 | LOW | L | MED | PARTIAL | NO | NO | OS-wide brand font decision — separate |
| UI-33 | Tables | Action menus overflow (historical) | UI-P2 | MED | S | LOW | YES | NO | YES | Verify portal/overflow on all More menus |
| UI-34 | Login | Atmosphere vs shell consistency | UI-P2 | LOW | S | LOW | YES | NO | YES | Minor polish only |
| UI-35 | Offers | Email deferred not always visually framed | UI-P2 | LOW | S | LOW | YES | DEFER | YES | Inline deferred note near Issue |

\* Charts only if pure frontend SVG/CSS over existing counts — else DEFER.

---

## Counts

| Priority | Count |
|---|---|
| UI-P0 | **0** |
| UI-P1 | **11** (UI-01–05, 07, 09–12, 15, 26) |
| UI-P2 | **20** |
| UI-P3 | **4** |

---

## Demo-Critical Subset (minimum before premium management demo)

1. UI-01 / UI-02 — chrome + header hierarchy  
2. UI-03 — skeletons  
3. UI-05 — dashboard primary CTA  
4. UI-09 — drawer next action footer  
5. UI-10 — applications header  
6. UI-15 — reports discovery  
7. UI-26 — handover success presentation  

Workflow College UAT can proceed **without** these; premium **management presentation** should include them.

---

## Explicitly Deferred (not UI matrix work)

| Item | Classification |
|---|---|
| Live Email / WhatsApp | FUTURE FEATURE / CONFIG |
| Lead score / Hot-Warm-Cold persistence | FUTURE FEATURE |
| Advanced selection queue | FUTURE FEATURE |
| Global audit page | FUTURE FEATURE |
| New reporting backend / warehouse | SEPARATE PRODUCT DECISION |
| Schema / RLS / lifecycle changes | OUT OF SCOPE |

---

## Backend Safety

| Question | Answer |
|---|---|
| Any matrix item requires migration? | **NO** for P1–P2 |
| Any requires RLS change? | **NO** |
| Any requires lifecycle change? | **NO** |
| Provider config required for polish? | **NO** |

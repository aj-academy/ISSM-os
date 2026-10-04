# ISSM Admissions — Role UX Plan

| Field | Value |
|---|---|
| Roles | Admin · Manager · Counsellor · Reviewer · Panel |
| Also considered | Principal / Admissions Head (observer) |
| Principle | Role experiences already exist — polish emphasis, not new permissions |

---

## 1. Admissions Admin

### Role Goal
Configure institution admissions, oversee full pipeline, manage team, ensure handover integrity.

### Home Screen Priority
1. Command Center  
2. Applications / Confirmed / Handover  
3. Reports  
4. Team / Settings  

### Top Information
1. Pipeline health (leads → confirmed)  
2. Overdue follow-ups / unassigned leads  
3. Pending documents & eligibility  
4. Pending handovers  
5. Team performance snapshot  

### Top Actions
1. Investigate Needs Attention queues  
2. Manage selection / offers / confirmation (as permitted)  
3. Open reports for management questions  
4. Team membership / role assignment  
5. Settings: cycles, intakes, offerings, requirements  

### Hide / De-emphasize
- Do not visually elevate Integrations/Automation as “live” when deferred  
- Avoid making Admin hub the demo hero  

### Emphasize
- Command Center decision zones  
- Handover completion state  
- Institution funnel  

### Default Landing
`/admissions/dashboard` (keep)

### Role UX Verdict
**IMPROVE** — functionally PASS; visual hierarchy on Dashboard/Reports/Team needs polish.

---

## 2. Admissions Manager

### Role Goal
Run daily admissions operations across counsellors and process queues without necessarily owning all setup.

### Home Screen Priority
1. Command Center  
2. Lead Desk / My Work (team scope)  
3. Applications & process queues  
4. Reports  

### Top Information
1. Today / overdue operational work  
2. Unassigned leads  
3. Queue backlogs (docs, eligibility, interviews)  
4. Offers pending response  
5. Counsellor load  

### Top Actions
1. Assign / rebalance leads  
2. Drive follow-up completion  
3. Unblock process queues  
4. Advance selection/offers/confirmations  
5. Review counsellor performance  

### Hide / De-emphasize
- Deep settings masters unless needed  
- Automation provider emptiness  

### Emphasize
- Today’s operational work  
- Needs Attention  
- Team-scoped work queue  

### Default Landing
`/admissions/dashboard` (keep)

### Role UX Verdict
**IMPROVE** — strong ops model; CTA and density polish.

---

## 3. Counsellor

### Role Goal
Convert enquiries through counselling: contact, follow-up, qualify, convert; stay on top of My Work.

### Home Screen Priority
1. Command Center (my-scoped) **or** Lead Desk — keep dashboard first, but Lead Desk is daily home in practice  
2. Lead Command Desk  
3. Follow-ups / My Work  
4. Calls  
5. Applications (converted context)  

### Top Information
1. My leads needing action  
2. Overdue / today’s follow-ups  
3. Lead status + next follow-up  
4. Source / programme context  
5. Linked application stage when converted  

### Top Actions
1. Open lead workspace  
2. Log call  
3. Create / complete follow-up  
4. Qualify / convert  
5. Open application when relevant  

### Hide / De-emphasize
- Team management, settings, integrations, automation  
- Institution-wide vanity KPIs that don’t drive counselling  

### Emphasize
- My Work + Overdue  
- New Lead (if permitted)  
- Drawer next action  
- Queue chips: My / Needs Follow-up / Overdue  

### Default Landing
`/admissions/dashboard` then natural jump to Leads — consider future soft-landing preference as UI-P3 (not required now).

### Role UX Verdict
**IMPROVE** — best operational fit already; drawer footer + desk polish lifts premium feel.

---

## 4. Application Reviewer

### Role Goal
Verify documents and decide eligibility quickly with clear application context.

### Home Screen Priority
1. Command Center (reviewer KPIs)  
2. Documents Queue  
3. Eligibility Queue  
4. Applications  

### Top Information
1. Pending documents count  
2. Pending eligibility count  
3. Application identity + programme  
4. Document completeness (n/m VERIFIED)  
5. Blockers affecting progress  

### Top Actions
1. Open document queue item  
2. Verify / reject / request resubmission  
3. Record eligibility decision  
4. Open application journey for context  

### Hide / De-emphasize
- CRM lead desk (already nav-hidden)  
- Offers / confirmation / team / settings  
- Funnel performance blocks (already suppressed)  

### Emphasize
- Queue counts as primary KPIs (already)  
- Verify / Decide eligibility as primary CTAs inside panels  
- Journey context without management actions  

### Default Landing
`/admissions/dashboard` (keep) — queues one click away.

### Role UX Verdict
**IMPROVE** — IA PASS; Documents panel visual polish UI-P1.

---

## 5. Panel Member

### Role Goal
Evaluate assigned interviews only; no management leakage.

### Home Screen Priority
1. Command Center (assigned interviews)  
2. My Assigned Interviews  
3. Applications (context)  

### Top Information
1. Upcoming / assigned interviews  
2. Applicant + programme  
3. Round label / schedule  
4. Evaluation status  
5. Outcome  

### Top Actions
1. Open assigned interview  
2. Record evaluation / outcome  
3. View application context  

### Hide / De-emphasize
- CRM, offers, confirmation, team, settings, reports (already constrained)  
- Broad pipeline KPIs  

### Emphasize
- Assigned interviews KPI + list  
- Evaluation primary action  
- Clear “view only” elsewhere  

### Default Landing
`/admissions/dashboard` (keep)

### Role UX Verdict
**PASS** functionally; **IMPROVE** lightly for interview detail polish and loading.

---

## 6. College Management / Principal (Observer Lens)

### Goal
Confidence in professionalism, control, and pipeline truth — usually via Admin/Manager demo.

### Should See
- Command Center funnel + confirmed counts  
- Application journey clarity  
- Confirmation → Student → Handover success  
- Clean reports (Funnel first)  

### Should Not See Mid-Demo
- Raw Team assign forms  
- Settings masters spaghetti  
- Automation “not configured” without framing  
- Loading text flashes  

### Perception Risks
Busy dashboard, report pill soup, admin Card screens.

---

## Cross-Role Rules

1. Never show unauthorized actions as disabled clutter if nav already hides them — keep panels honest.  
2. Primary CTA must match role goal.  
3. Same design system for all roles — variation is **content**, not **theme**.  
4. Empty states must be role-aware (“No assigned interviews” vs “No leads in institution”).  

---

## Summary Table

| Role | Goal Fit | Visual Premium | Verdict |
|---|---|---|---|
| Admin | Strong | Needs polish | IMPROVE |
| Manager | Strong | Needs polish | IMPROVE |
| Counsellor | Strongest ops | Needs polish | IMPROVE |
| Reviewer | Strong IA | Panel polish | IMPROVE |
| Panel | Strong constraint | Light polish | IMPROVE / near PASS |

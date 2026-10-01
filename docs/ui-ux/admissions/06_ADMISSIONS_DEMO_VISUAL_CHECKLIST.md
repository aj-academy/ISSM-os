# ISSM Admissions — Demo Visual Checklist

Use before every college demo / management presentation.

| Field | Value |
|---|---|
| Viewports | 1366×768 and 1440×900 |
| Data | Synthetic / demo only |
| Build | Known good main or approved polish branch |
| Rule | If anything fails P0 visual breakage → fix or avoid screen |

---

## Pre-Demo Environment

- [ ] Correct institution / demo dataset loaded  
- [ ] All five roles credentials verified (no password display on screen share)  
- [ ] No real student PII  
- [ ] Providers framed as **DEFERRED** if Integrations/Automation shown  
- [ ] Browser zoom 100%  
- [ ] Sidebar expanded for first impression (then collapse only if intentional)  

---

## Global Chrome

- [ ] No hydration warning in console  
- [ ] No clipped More menus  
- [ ] No horizontal page overflow (except intentional table scroll)  
- [ ] Focus rings not broken  
- [ ] Brand logo + ISSM naming correct  

---

## Screen Checklist

### Login
- [ ] Alignment clean  
- [ ] Logo sharp  
- [ ] Error state (wrong password) calm — test once offline  
- [ ] No secret leakage  

### Dashboard
- [ ] Role variant correct for logged-in user  
- [ ] KPIs load (no error banner)  
- [ ] Funnel visible (non-reviewer/panel)  
- [ ] Today / overdue numbers match story  
- [ ] Click one queue — lands correctly  
- [ ] No overlapping cards at 1366  

### Lead Desk
- [ ] Title / primary New Lead visible (if permitted)  
- [ ] Queue chips usable  
- [ ] Search works  
- [ ] Table readable; statuses visible  
- [ ] Open desk drawer  

### Lead Drawer
- [ ] Identity + status clear  
- [ ] Next action obvious  
- [ ] Tabs switch Overview / Journey / Communication / Application  
- [ ] Close / Escape works  
- [ ] No cut-off actions at bottom (scroll known)  

### Follow-ups / My Work
- [ ] Buckets Today / Overdue clear  
- [ ] Complete / reschedule actions visible  
- [ ] Empty state acceptable if demo data light  

### Calls
- [ ] List loads  
- [ ] Outcomes readable  
- [ ] Link back to lead works  

### Applications List
- [ ] Filters usable  
- [ ] Stage / next action columns scannable  
- [ ] Open an application  

### Application Journey
- [ ] Current Stage visible in <5 seconds  
- [ ] Next Action CTA works  
- [ ] Blockers show only when true  
- [ ] Lifecycle stepper states readable  
- [ ] Stage tabs preserve query where expected  

### Documents
- [ ] Completeness summary visible  
- [ ] Verify/reject only for permitted roles  
- [ ] No public storage URLs on screen  

### Eligibility
- [ ] Decision UI clear  
- [ ] Notes/reason path works  

### Assessment
- [ ] Required vs not required clear  
- [ ] Config labels (MET/etc.) correct for demo programme  

### Interviews
- [ ] Round labels correct  
- [ ] Panel role sees only assigned path  

### Selection
- [ ] Decision states readable  
- [ ] Unauthorized roles cannot act  

### Offers
- [ ] Status badges correct  
- [ ] Issue path demoable without email provider  
- [ ] Deferred email stated if asked  

### Confirmation
- [ ] Prerequisites/blockers honest  
- [ ] Confirm action role-gated  

### Handover
- [ ] Success state shows Student / Handover / Enrollment clearly  
- [ ] No IDENTITY_CONFLICT narrative  

### Reports
- [ ] Default to Funnel if possible  
- [ ] Filters apply  
- [ ] Export buttons present but not chaotic  
- [ ] Avoid lingering on all 14 report pills  

---

## States Spot-Check

| State | Check |
|---|---|
| Loading | [ ] No long blank white; acceptable interim |
| Empty | [ ] Explains why + next step |
| Error | [ ] Friendly; retry if available; no stack traces |

---

## Responsive Spot-Check (1366 & 1440)

- [ ] Topbar search usable  
- [ ] Sidebar collapse works  
- [ ] Tables scroll inside wrap, not page  
- [ ] Drawer not oversized off-screen  
- [ ] Filter bars wrap without covering primary CTA  

---

## Role Pass (minimum)

| Role | Must look intentional |
|---|---|
| Admin/Manager | Dashboard + Applications + Handover + Reports(Funnel) |
| Counsellor | Lead Desk + Drawer + My Work |
| Reviewer | Docs + Eligibility queues |
| Panel | Assigned interviews |

---

## Demo Path Recommendation (visual quality)

1. Login  
2. Manager Dashboard  
3. Lead Desk + Drawer  
4. Application Journey (docs → … → offer)  
5. Confirmation + Handover success  
6. Reports Funnel only  
7. Optional: Reviewer / Panel quick switch  

**Avoid unless framed:** Settings deep forms, Automation channels, Integrations history.

---

## Sign-off

| Item | Value |
|---|---|
| Presenter | |
| Date | |
| Viewport | |
| Visual blockers found | 0 / list |
| Proceed with demo | YES / NO |

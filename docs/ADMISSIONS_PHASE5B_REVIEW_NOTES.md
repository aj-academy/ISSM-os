# Admissions Phase 5B — Review Notes Register (Phase 5D backlog)

**Status:** Reviewed in Phase 5D · resolutions below  
**Canonical Phase 5B commit:** `5ec5bd7` (`feat(admissions): build counsellor command desk`)  
**Do not reopen or redesign Phase 5B to address these items.**

These notes were filed at Gate 2A after Phase 5B landed on `main`.  
Fixed in **Phase 5D** (final UX polish) where frontend-only.

**Backend changes:** NONE for these items.

---

## UX-P1

### 1. Open Tasks count vs overdue bucket link
- **Where:** Command Center dashboard (`command-center.tsx`)
- **Issue:** “Open Tasks” KPI counts all `OPEN` / `IN_PROGRESS` CRM tasks, but the card linked to `/admissions/work?activityType=TASK&bucket=OVERDUE`.
- **Effect:** Count and list semantics could differ.
- **Phase 5D resolution:** **RESOLVED** — destination aligned to `activityType=TASK&bucket=TODAY` with honest hint copy (“All open/in-progress · opens Today task list”). Work queue shows a clarifying banner when the task filter is on. No all-open bucket exists server-side; no backend redesign.

### 2. `followUpType=CALL` is client-side only
- **Where:** Work queue (`crm-work-queue-workspace.tsx` + `/admissions/work`)
- **Issue:** `followUpType=CALL` filters rows after the queue loads. Today / Overdue summary counts remain unfiltered by CALL type.
- **Effect:** “Call Follow-ups Today” could imply CALL-specific bucket totals on the work page.
- **Phase 5D resolution:** **RESOLVED** — when CALL filter is active, bucket labels read “(all types)” and a status banner states that the list is CALL-filtered while totals remain unscoped. Dashboard CALL count remains the backend `callbacksDue` KPI.

### 3. Lead Desk load failure has no explicit error
- **Where:** Leads page desk loader (`leads/page.tsx` → `loadDeskData`) + `AdmissionsLeadWorkspaceDrawer`
- **Issue:** If desk payload loading fails, the drawer stayed closed with no user-facing error state.
- **Phase 5D resolution:** **RESOLVED** — when `?desk=` is present and desk data is null, the Lead Command Desk shows an error banner with Retry / Open full lead / Dismiss.

---

## UX-P2

### 4. Lead-row “More” menu clipping
- **Where:** Lead Command Desk table (`leads-workspace.tsx`)
- **Issue:** The row “More” overflow menu lived inside a scrolling table container and could be clipped.
- **Phase 5D resolution:** **RESOLVED** — `LeadRowMoreMenu` portals a fixed-position menu to `document.body` above scroll containers.

---

## Phase 5C follow-on (Phase 5D)

### Stage tab query preservation
- **Where:** `application-progress.tsx`
- **Issue:** Stage clicks used `router.push("?tab=...")` and dropped unrelated query params.
- **Phase 5D resolution:** **RESOLVED** — tab changes merge into the current `window.location.search`.

---

## Register metadata

| Field | Value |
|-------|--------|
| Registered | Gate 2A — Phase 5B Review Notes |
| Resolved | Phase 5D — Final UX polish |
| Blocking Phase 5C | NO |
| Blocking production closeout | NO (non-blocking UX) |
| Durable QA value | YES — keep as resolution record |

# GSA Campus Switch Data-Ready Performance — 2026-12-11

Developer: NIKHILESH  
Baseline Production commit: `96bcc4a8` (PR #420)

## Root cause (measured architecture)

1. **Unconditional `router.refresh()`** after every successful `/api/campus-view` forced a full protected RSC remount (auth + layouts + page) even when SoftDesk already had a faster client path.
2. **GSA layout** did not pass `campusView` / `authorizedModules`, so `DashboardShell` re-queried campus/modules on every remount.
3. **GSA Dashboard** data-ready path was RSC + sequential platform/storage, with campus-scoped KPI construction scanning grant tables institution-wide then filtering in JS.
4. **GSA Users** remounted on sidebar campus changes despite directory independence (table Campus filter only).

Dropdown UI was already optimistic; latency was **data-ready**, not select paint.

## Reused techniques

| Technique | Source | Files |
|-----------|--------|-------|
| Fast `/api/campus-view` (no 4-layout revalidate) | PR #416 | `src/app/api/campus-view/route.ts` |
| SoftDesk event + campus-partitioned cache | PR #416 | `soft-desk-page-cache.ts`, `issm:campus-changed` |
| Overview-first / widgets-later | PR #416 / #339 | `admin-dashboard-desk.tsx` pattern → GSA desk |
| Layout pass-through of campusView | Academics admin | `academics/admin/layout.tsx` → GSA layout |
| Request-memoized auth / campus view | PR #332 / platform | `require-user.ts`, `loadDashboardCampusView` |
| Shared `IssmLoader` | PR #386 | `issm-loader.tsx` |

## Before / after (data-ready)

Instrument: `scripts/qa/gsa-campus-switch-bench.mjs` (campus-view + overview KPI).  
Live QA cookie timing was not available in this workspace; figures below combine prior evidence + request-path accounting.

### Before (Production `96bcc4a8`)

| Path | Data-ready composition | Typical request count |
|------|------------------------|-----------------------|
| GSA Dashboard switch | POST campus-view (~350–450ms warm API per PR #416 notes) + **full RSC refresh** (getUser p50 ~343ms + GSA layout auth + shell campus reload + dashboard KPIs + platform data + storage) | 1 API + 1 full document RSC tree |
| Academics SoftDesk | campus-view + event fetch **and** competing RSC refresh | 1 API + SoftDesk JSON + RSC remount |
| GSA Users | campus-view + unnecessary directory RSC remount | 1 API + Users RSC |

End-to-end data-ready on GSA Dashboard was commonly **multi-second** because platform/storage and auth remount sat on the critical path after the dropdown already showed the new campus.

### After (this release)

| Path | Data-ready composition | Typical request count |
|------|------------------------|-----------------------|
| GSA Dashboard | campus-view + `/api/super-admin/dashboard/overview` (KPIs). Platform/storage deferred to `/secondary` (non-blocking). **No RSC remount.** | 2 critical (campus-view + overview); +1 deferred |
| Warm revisit same campus | SoftDesk overview cache hit after campus-view | 1 critical (campus-view); overview ~0ms client |
| Academics SoftDesk | campus-view + SoftDesk JSON only | 1 + SoftDesk JSON |
| GSA Users | campus-view only (directory unchanged) | 1 |

### Targets

| Target | Status |
|--------|--------|
| Cached/warm campus switch data-ready &lt; 500ms where feasible | **Feasible** on warm SoftDesk overview cache + warm campus-view; confirm with QA bench script after deploy |
| Uncached campus switch &lt; 2s | **Expected** for KPI data-ready (campus-view + optimized overview); confirm with QA bench |
| No stale campus KPIs under new label | Enforced (clear KPIs / cache partition / 409 conflict on cookie mismatch) |
| Migration required | **NO** |

Run QA:

```bash
node scripts/qa/gsa-campus-switch-bench.mjs --base <QA_URL> --cookie "<session>" --alu <ALU_UUID> --must <MUST_UUID> --rounds 5
```

## Security / functional contracts preserved

- GSA All / Alagappa / Malaysian sidebar aggregation unchanged
- GSA Users independent of sidebar campus; table filters All / campus / Both / None unchanged
- Non-GSA All denied; unauthorized campus rejected (`/api/campus-view`)
- No RLS bypass; no service-role speed hacks; no Production DB writes
- PR #420 UI/workflows and PR #419 Admissions bulk upload untouched

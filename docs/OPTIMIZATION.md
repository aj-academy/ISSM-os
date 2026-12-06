# Where to optimize, and how

This is the speed map for ISSM College OS. The app is one Next.js server with three modules (Admissions, Academics, Placements) on one Supabase database. A page feels slow when the server runs several exact `COUNT(*)` queries, or waits for those queries before it sends the screen.

Do not turn off Row Level Security. Do not add dummy data to the production database. Measure on QA first.

## What already helps

| Place | What it does |
| --- | --- |
| `src/app/(protected)/admissions/leads/page.tsx` | The Lead Desk shell returns before the row query. Rows load from `POST /api/admissions/leads/desk-page` with `skipCount` and `skipAttribution`. |
| `src/server/services/admissions/leads.ts` | Badge totals use indexed head counts, then stay in memory for 20 seconds. Do not replace this with a download of every lead and `.length`. That path loaded about 5,000 rows and took 3–7 seconds. |
| `src/server/services/admissions/applications.ts` | The default Applications list no longer waits on an exact count. |
| `src/components/layout/issm-sidebar-nav.tsx` | The next Admissions page starts loading on pointer down. |
| `next.config.ts` | A page you opened in the last 30 seconds opens again from the client cache (`staleTimes.dynamic`). |
| `src/app/globals.css` (`.lead-desk-datatable`) | The lead table stays inside the screen. Rows scroll. The next-page control stays under the rows. |
| `src/components/auth/session-inactivity-guard.tsx` | One missing-session result is checked again before sign-out. A real expired session still signs out. |

## Admissions — do these next

### 1. Command Center (slowest first open)

**Where:** `src/server/services/admissions/reporting/index.ts`, function `getDashboardPrimaryAnalytics`. Called from `src/app/(protected)/admissions/dashboard/dashboard-metrics.tsx`.

**Why:** One visit fires many exact head counts (leads, tasks, follow-ups, and the queue RPC). On a busy QA session this page took from a few seconds up to about a minute.

**How:**

1. Keep the page shell in `loading.tsx` (`AdmissionsRoutePending`). Do not block that shell on the counts.
2. Replace the parallel head counts with one Postgres function that returns the KPI json in a single index scan, the same shape as `get_admission_lead_queue_counts`.
3. Leave charts on the existing secondary stream (`deferSecondaryCharts`). Do not pull them back into the first paint.
4. Approve the SQL on QA before production. Indexes to use are already in `supabase/migrations` (`admission_leads_inst_created_id_idx`, `admission_leads_inst_status_created_idx`, `admission_leads_next_follow_up_idx`).

### 2. Lead Desk rows

**Where:** `listLeads` and `hydrateLeadDeskPageRows` in `src/server/services/admissions/leads.ts`. The client calls `src/lib/admissions/lead-desk-page-client.ts`.

**Why:** A page of 50 rows is often about 1.5 seconds to read plus about 1 second to attach programme, staff, and source names. Under load the API has taken 3–8 seconds.

**How:**

1. Keep `skipCount: true` on the first page. The badge total is the footer number.
2. Keep the three label lookups. Do not go back to PostgREST embeds on `admission_leads`. Those embeds were slower under RLS.
3. The label maps in `hydrateLeadDeskPageRows` should stay cached for a short time per institution so the second page does not repeat them.
4. Default date filter stays Last 30 Days so the read uses `created_at`. Do not scan the full table for the first screen.
5. Page size stays in `src/lib/admissions/lead-desk-table.ts`. 50 is the current default. 100 and 200 remain in the control. Larger pages cost more hydrate time.

### 3. Lead badges

**Where:** `countLeadQueues` and `countLeadQueuesByIndexedHeadCounts` in `src/server/services/admissions/leads.ts`. The browser calls `POST /api/admissions/leads/desk-bootstrap` with `countsOnly: true` from `src/components/admissions/leads-workspace.tsx`.

**Why:** Eight exact counts still run the first time. They must not run again on the same render, and they must not wait for filter catalogues.

**How:**

1. Keep the counts request separate from catalogues (`skipCounts` on the catalogue call).
2. Keep the 20 second server cache. Key it by institution, user, and profile so a counsellor never sees a manager’s totals.
3. Give the cache an explicit type (`LeadQueueCountTotals`). Do not type it as `ReturnType` of `countLeadQueues`. That cycle fails `npm run typecheck`.
4. Update the ref that publishes badges inside `useLayoutEffect`, not during render. Updating it during render fails lint (`react-hooks/refs`).

### 4. Duplicate Inbox

**Where:** `src/server/services/admissions/lead-duplicate-inbox.ts` and `GET /api/admissions/duplicates/queue-counts`.

**Why:** The list uses an estimated count, which is fine. The queue-count route has still taken 1–8 seconds.

**How:** Count the inbox badges in one grouped query on `received_at` and `status`, with the institution filter. Do not run a separate exact count per badge.

### 5. First click between Admissions pages

**Where:** `src/app/(protected)/admissions/layout.tsx` and each `page.tsx` under `src/app/(protected)/admissions`.

**Why:** The layout is `force-dynamic`. The first open of a route still runs auth plus that page’s query. Later clicks within 30 seconds reuse the client cache.

**How:**

1. Return the page chrome inside `Suspense`, and put the list query in the child, as Leads and Applications already do.
2. Do not `await` the list in the page function when the client can load it (Leads already defers this).
3. Prefetch only the link under the pointer (`prefetch={false}` plus `onPointerDown`). Do not prefetch every sidebar link on mount.

### 6. Settings, imports, and detail pages

**Where:**

- `src/app/(protected)/admissions/settings/page.tsx` loads cycles, intakes, offerings, programmes, documents, and assessments in one function.
- `src/app/(protected)/admissions/applications/[applicationId]/page.tsx` loads the application and related universities together.
- `src/app/(protected)/admissions/leads/[leadId]/page.tsx` loads the full lead before paint.

**How:** Paint the header first. Load the heavy block for the open tab after paint. Do not load every settings section on first open.

## Other modules

Use the same pattern. Do not invent a second loader, date formatter, or upload progress timer. Those already live in `src/components/ux/issm-loader.tsx`, `src/lib/datetime/display-format.ts`, and `src/lib/uploads/upload-progress.ts`.

| Module | Where | How |
| --- | --- | --- |
| Academics dashboard | `src/server/services/dashboard/academic-ops.ts` | Several exact counts. Fold the stock numbers into one RPC. Keep the page `loading.tsx`. |
| Academics attendance and classes | `src/app/(protected)/academics/**/page.tsx` | These pages are `force-dynamic`. Return the shell, then query the visible page of rows with a date or section index. |
| Placements lists | `src/app/(protected)/placements/**` | Keep the table workspace height (`issm-table-workspace` in `src/app/globals.css`) so the pager stays on screen. Skip exact counts on the first page. |
| Super admin | `src/server/services/global-admin/platform-data.ts` and `dashboard.ts` | Many exact counts. Load the directory page only. Load platform totals after paint. |
| Notifications | `src/server/services/notifications/v1-inbox.ts` | Do not block the shell on the unread count. The bell already has a `Suspense` boundary in the dashboard shell. |

## How to change a slow list

1. Log one number: time for the page query, time for counts, time for label hydration.
2. If the count is the wait, drop the exact count on first paint and show “has more” until the badge total arrives.
3. If hydration is the wait, batch by id (one `.in()` per table), then cache the labels.
4. If the whole page is the wait, return the shell and load the list from a route handler.
5. Confirm with `EXPLAIN` that the filter uses an existing index. Add an index only after QA proves a sequential scan, and only with an approved migration.
6. Run `npm run lint` and `npm run typecheck` before pushing. The quality job stops on the first failure, so a lint error hides later type errors.

## What not to do

- Do not `select` every lead and count with `.length`. It moves the whole table over the network.
- Do not cache lead-read permission for a minute across requests. A later call must still deny a reader who just lost access. `loadServiceLeadReadAccess` in `src/server/services/admissions/lead-read-access.ts` is request-scoped on purpose. Tests in `tests/unit/admissions.production-lead-read-access.test.ts` cover that.
- Do not treat a busy database as a signed-out user. Only a confirmed expired or revoked session may call `logoutAction`.
- Do not prefetch the whole sidebar. That repeats the slow queries for every link.
- Do not put demo rows in the production project `ulfpefapjpglqrqbmgxp`. QA seed stays on `wfjfqrhrvfxhtehipnwv`.

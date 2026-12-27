# ISSM OS Production performance optimization package

**Date:** 27 December 2026  
**Production project:** `ulfpefapjpglqrqbmgxp`  
**Application:** https://one.issm.in  
**Investigation mode:** read-only. No Production DDL, DML, grants, timeout changes, or deployment.  
**Stats window:** `pg_stat_statements` reset `2026-12-22 06:42:48+00`.  
**Approval gate:** one consolidated optimization branch, QA validation, and Production apply only after explicit approval.

This package covers the identified hotspots only. It does not repeat a generic audit.

---

## 1. Confirmed Production baseline (this investigation)

| Signal | Observed 27 Dec 2026 | Notes |
|---|---|---|
| Database size | 750 MB | `pg_database_size` |
| Public schema tables / indexes | 370 MB / 304 MB | Indexes are 45% of public relation size |
| WAL directory | 688 MB, 44 files | Plus `min_wal_size=1024MB` reservation pressure |
| Compute disk | **2 GB gp3**, 3000 IOPS | 82% utilization is a small-disk problem, not table bloat |
| Connections | 33 at capture; max 60 | 17 idle PostgREST |
| Cache hit | tables 99.82%, indexes 99.81% | Matches the supplied baseline |
| Statement timeout | `authenticated` / `authenticator` **8s**; `anon` 3s | Matches 7.80s / 7.81s maxima |
| Timeouts in last 24h logs | **7** | Matches supplied baseline |
| PITR | disabled | Daily physical backups completed 20–26 Dec 2026 |
| `anon` table grants | **none** on `public` | Permission-denied is fail-closed, not an open grant |

HTTP 140/140, 159 ms average, p95 335.85 ms, CPU 3%, RAM 54% remain the supplied application baseline. Database work below is the source of the multi-second tails.

---

## 2. Root causes, severity, modules, fixes

### P0 — Notifications unread exact count

**Severity:** P0  
**Modules:** Notifications V1 inbox / bell  
**Evidence:**

- Statement matches the supplied hotspot exactly: **2,141 calls**, mean **359.83 ms**, max **5,583.38 ms**, **770,406 ms** total (**23.09%** of all recorded statement time since 22 Dec). The supplied **36.38%** figure is consistent with a slow-query subset, not the whole instance.
- Caller is not primarily `GET /api/notifications?view=count`. Current UI loads `/api/notifications?limit=15&page=1&skipTotal=1` from `src/components/notifications/admissions-notification-provider.tsx`. That still runs an exact unread `COUNT` in `listOwnNotificationsPaginated()` (`src/server/services/notifications/v1-inbox.ts`). Inbox list: **2,076 calls**, mean **11.92 ms**. Unread count is the expensive sibling.
- `countOwnUnreadNotifications()` is the `view=count` path and is used by `04-production-safe-test.js`. Academics uses a cheaper count: `src/server/services/notifications/inbox.ts` (**22 calls**, mean **13.21 ms**) without `expires_at`.
- Volume: **15,567** notifications, **10,638** unread, 48 recipients. Hottest recipient has **5,050** unread. 15,449 rows have `scope_id`.
- RLS already uses InitPlan wrapping (`20261217130131`, applied). Remaining per-row cost is restrictive policy `notifications_scope_guard` → `operational_scope_visible(scope_id)`.
- Existing indexes are present, including `notifications_user_inst_unread_idx`. Planner evidence on Production as table owner:

```
-- live unread predicate with expires_at OR
Bitmap Index Scan on notifications_user_unread_idx
Recheck: user_id + read_at IS NULL
Filter: institution_id AND (expires_at IS NULL OR expires_at > now())
cost ~1283, ~3478 rows

-- same predicate without expires_at OR
Index Only Scan using notifications_user_inst_unread_idx
cost ~139
```

`notifications_user_unread_idx` has **2,198,344** tuples read across 2,193 scans.

**Root cause:** every inbox refresh performs an exact unread count over thousands of unread rows, with an `expires_at` OR predicate that prevents the better composite unread index, then evaluates REAL/TEST scope per remaining row.

**Do not:** add another unread index blindly; grant anon; drop `operational_scope_visible`; raise the 8s timeout.

**Proposed fix (after approval):**

1. Application: stop exact unread counts on bell/inbox refresh. Return a capped badge (`limit 100` / `99+`) or reuse the already-fetched unread page. Keep exact count only on the full notifications history screen.
2. SQL rewrite, if exact count remains required: split `expires_at IS NULL` and `expires_at > now()` so each branch can use a matching partial index. Confirm with `EXPLAIN` on QA first.
3. Keep RLS and REAL/TEST isolation unchanged.
4. Polling: provider already uses Realtime plus 45s fallback. After the count is cheap, keep that model. Do not add a second poller.

**Migration requirement:** none for the application-only fix. A split-predicate rewrite may need no new index. Create an index only if QA `EXPLAIN` still shows the weak plan.

**Acceptance:** unread-count mean < 50 ms, max < 250 ms, zero statement timeouts; inbox badge still matches unread semantics for values 0–99; REAL/TEST isolation unchanged.

---

### P0 — Admissions leads 3.97 s retrieval is Command Center, not Lead Desk

**Severity:** P0  
**Modules:** Admissions Command Center advanced filters  
**Evidence:**

- The 3.97 s / 7.80 s statement selects exactly:

  `id, status, source, primary_source_id, assigned_to_user_id, programme_id, admission_program_offering_id, created_at, converted_application_id, next_follow_up_at`

  with `institution_id`, `deleted_at IS NULL`, created-at range, `source = ANY (...)`, `ORDER BY created_at DESC, id DESC`, `LIMIT/OFFSET`.
- That select list exists only in `loadInstitutionLeads()` in `src/server/services/admissions/command-center-population.ts`. Page size is **500**. Client is **authenticated**, so RLS stays on.
- Lead Desk page select is `LEAD_DESK_PAGE_SELECT` in `src/server/services/admissions/leads.ts`. The healthy desk statement is **297 calls**, mean **26.95 ms**, max 3,276.90 ms. Do not treat Lead Desk list as the 3.97 s defect.
- Production lead volume: **59,920** total, **39,317** active.
- `admission_leads` has **35** indexes already. Several pagination indexes from `20261219120000` / `20261219140000` are **not** on the Production ledger.
- SELECT RLS: InitPlan institution/reader checks, then per-row `admissions_lead_row_visible(assigned_to_user_id)` plus restrictive `operational_scope_visible(scope_id)`.
- Planner stats are unsafe: `pg_stat_user_tables.n_live_tup = 1720` vs 59,920 actual rows; `last_analyze` and `last_autoanalyze` are null. `seq_tup_read = 1,524,212`.

**Root cause:** advanced Command Center filters materialize the filtered lead population through authenticated PostgREST pages of 500, under per-row lead visibility and REAL/TEST scope checks, using OFFSET. One dashboard filter can issue many ~4 s pages and hit the 8 s timeout.

**Do not:** add more lead indexes as the first action; switch Command Center to an unscoped service-role read; weaken counsellor portfolio RLS.

**Proposed fix (after approval):**

1. Replace `loadInstitutionLeads()` row materialization with a scoped aggregation / id-set RPC that preserves `loadServiceLeadReadAccess` rules: institution, counsellor assignment, unassigned visibility, REAL/TEST `scope_id`.
2. If any page fetch remains, use keyset `(created_at, id)` instead of OFFSET.
3. After approval, run `ANALYZE public.admission_leads` as maintenance. This is not an index change.
4. Review existing unapplied Lead Desk migrations separately. Do not re-create indexes that already exist on Production (`admission_leads_institution_active_idx`, assignee/follow-up indexes, source indexes).

**Migration requirement:** new scoped RPC and grants, SECURITY INVOKER or service_role-only with app-layer authz, `REVOKE` from `public`/`anon`. No RLS drop.

**Acceptance:** filtered Command Center lead population p95 < 500 ms at current Production volume; counsellor still cannot see another counsellor’s leads; TEST users cannot see REAL rows.

---

### P0 — Follow-up work-queue counts, not Lead Desk overdue heads

**Severity:** P0  
**Modules:** Admissions My Work / Team Work  
**Evidence:**

- The 7.81 s maximum is `admission_lead_followups` exact counts with inner embed:

  `id, admission_leads!inner(assigned_to_user_id, programme_id, deleted_at)`

- Caller: `countFollowupsForWorkQueue()` in `src/server/services/admissions/lead-followups.ts`. `getWorkQueueCounts()` in `src/server/services/admissions/work-queue.ts` fires TODAY / OVERDUE / UPCOMING / COMPLETED in parallel, each also counting CRM tasks.
- Hottest variants:
  - TEAM overdue-style count: **6 calls**, mean **6,140.75 ms**, max **7,805.67 ms**
  - MY scoped count: **43 calls**, mean **2,511.11 ms**, max **7,359.53 ms**
- `admission_lead_followups` has only **210** live rows. Table size is not the cause.
- SELECT policy calls `admissions_lead_id_visible(lead_id)` per follow-up. That function re-reads `admission_leads` and then `admissions_lead_row_visible()`. The PostgREST inner join reads the same lead again.
- Follow-up indexes already exist, including `admission_lead_followups_open_due_idx` and `admission_lead_followups_inst_lead_status_due_idx`.
- Lead Desk overdue heads are a different path (`next_follow_up_at` on `admission_leads`). `count_admission_lead_queues_scoped` is in use: **158 calls**, mean 96.20 ms, max 4,540.29 ms. `get_admission_lead_queue_counts` exists. `admissions_count_lead_queues_filtered` is **absent** from Production.

**Root cause:** work-queue badges run four exact PostgREST inner-join counts, each re-checking lead visibility per follow-up, in parallel, until the 8 s timeout.

**Proposed fix (after approval):**

1. One SECURITY INVOKER (or service_role with explicit access object) RPC that returns the four follow-up buckets in a single pass, joining `admission_leads` once and applying the same assignment / REAL/TEST predicates.
2. Stop parallel four-way exact head counts.
3. Keep `requireAdmissionsUser`, TEAM permission `canManageLeadOps`, and counsellor MY scope.

**Migration requirement:** new count RPC + grants. No new follow-up index unless QA plans show a sequential scan.

**Acceptance:** work-queue counts p95 < 300 ms; OVERDUE/TODAY totals unchanged for MY and TEAM; counsellor TEAM remains forbidden.

---

### P1 — `campus_dashboard_overview_counts` is RLS helper cost, not student volume

**Severity:** P1 (user-visible Academics dashboard; low row counts)  
**Modules:** Academics / Super Admin campus dashboard  
**Evidence:**

- RPC: **17 calls**, mean **2,552.80 ms**, max **6,531.99 ms**. Matches the supplied baseline.
- Caller: `src/server/services/dashboard/super-admin-dashboard.ts`.
- Production academics volume: **0** `student_profiles`, **0** enrolments, **18** faculty, **65** campus-access rows.
- Direct `student_profiles` campus reads are **1.43 ms**. The RPC is three orders of magnitude slower with empty student tables.
- Function is SECURITY INVOKER, applied as `20261210130000`.
- `faculty_profiles` SELECT policies are **not** InitPlan-wrapped. `faculty_profiles` has **18,111** sequential scans.
- `student_profiles` restrictive policy still calls `user_id_data_class_visible(user_id)` per row. `operational_row_campus_visible()` is plpgsql and queries `user_campus_access`.
- `student_profiles.data_class` does **not** exist. Isolation is on `users.data_class`. Do not add that column.

**Root cause:** campus overview pays repeated SECURITY DEFINER helper and unwrapped faculty RLS evaluation. It is not scanning a large student table.

**Proposed fix (after approval):**

1. Rewrite faculty/student/enrolment SELECT helpers to InitPlan form, preserving predicates.
2. Keep SECURITY INVOKER and campus membership checks.
3. Re-measure. If still slow with 0 students, profile `operational_row_campus_visible` and `user_campus_access` policies before adding indexes. Partial campus indexes from `20261210130000` should be verified present; do not duplicate them.

**Acceptance:** RPC mean < 150 ms, max < 500 ms on Production-shaped QA; campus isolation unchanged; GSA campus switch still scoped.

---

### P1 — Schema errors: four different dispositions

Production logs, last 24h:

| Error | Last 24h | Disposition |
|---|---|---|
| `admission_fee_discussions.next_action_notes` | 27 Dec 10:18:39 | **Application defect** |
| `users.login_username` | 26 Dec 18:27:22 | **Unapplied migration + live caller** |
| `student_profiles.data_class` | 27 Dec 08:13 | **No current app SELECT found** |
| `user_roles.role` | 27 Dec 08:13 | **No current app SELECT found** |

Failed statements are absent from `pg_stat_statements`, which is expected.

**1. `admission_fee_discussions.next_action_notes` — fix the caller, do not add the column**

- Column exists on `admission_counsellor_discussions` only. Fee table Production columns include `remarks`, `scholarship_notes`, `payment_plan_notes`, not `next_action_notes`.
- Callers selecting the counsellor column list against either table:
  - `src/server/services/admissions/discussion-workspace-list.ts` (`discussionTable` may be `admission_fee_discussions`)
  - `COUNSELLING_DISCUSSION_PAGE_SELECT` in `src/server/services/admissions/counsellor-discussions.ts`
- Successful fee queries in stats select `application_id, status` only.

**Fix:** table-specific select lists. Map fee notes from existing fee columns. Do not `ALTER TABLE admission_fee_discussions ADD next_action_notes` unless product later requires that field.

**2. `users.login_username` — existing migration, not applied**

- Caller: `src/server/auth/resolve-login-email.ts`.
- Migration `20261112110000_users_login_username.sql` exists in repo and is marked local-only. Production ledger has **no** `login_username` version. Column is absent.
- Username login currently fails closed with `INTERNAL_ERROR`.

**Fix:** after approval, apply the existing migration. Do not invent a second username column. Keep lookup service-role only.

**3. `student_profiles.data_class` — do not add the column**

- Current app reads `users.data_class`. Student isolation uses `user_id_data_class_visible(student_profiles.user_id)`.
- Two errors at 08:13, one second apart from `user_roles.role`. That pairing is a diagnostic probe pattern, not an application SELECT found in this tree.

**4. `user_roles.role` — do not add the column**

- Live auth select is `user_roles.status, roles!inner(code)` (`src/server/authz/require-user.ts`). Production `user_roles` columns: `id, user_id, role_id, status, assigned_at, assigned_by, created_at, updated_at`.

**Acceptance:** zero repeats of the fee-discussion and username errors after the caller/migration fixes; no new columns on `student_profiles` or `user_roles`.

---

### P1 — Anonymous permission-denied and invalid UUID

**Anonymous / permission denied**

Last 24h permission-denied bursts:

- `users`, `user_roles`, `user_module_roles`, `user_module_access` at 26 Dec 12:19–12:20 and 27 Dec 07:06
- `user_campus_access` at 26 Dec 12:20 and 27 Dec 07:47

`information_schema.role_table_grants` for `anon` on `public` returned **0** rows. RLS is enabled. This is fail-closed behaviour.

The denied tables match the authenticated bootstrap in `require-user.ts`. `/api/notifications` and `/api/academics/*` skip proxy session refresh (`src/proxy.ts`) and must enforce auth in the route. A request that reaches PostgREST as `anon` will be denied.

**Fix:** keep grants revoked. Ensure unauthenticated notification/academics/bootstrap requests return 401 in the app before any table read. Do **not** grant `anon` SELECT.

**Invalid UUID**

- Confirmed log: `invalid input syntax for type uuid: ""` at 27 Dec 10:18:12, 27 seconds before the fee-discussion column error.
- `getLead()` already rejects non-UUID ids. Other UUID entry points remain uneven (`direct-faculty` recipients `campusId`, some route params).
- Empty-string UUID is an application validation defect.

**Fix:** reject blank/non-UUID identifiers at the route/service boundary with 400. Do not coerce `""` to a query.

**Acceptance:** zero `22P02` empty UUID errors; unauthenticated table probes still 401/permission denied; no new anon grants.

---

### P1 — Disk, pooling, backups

**Disk 82%:** compute volume is **2 GB**. Database 750 MB + WAL 688 MB already consume most of that volume. Largest relations: `admission_leads` 127 MB (99 MB indexes), `admission_lead_import_rows` 99 MB, `admission_domain_events` 79 MB. This is capacity, not a need to delete records.

**Bloat / stats:** `admission_leads` stats are stale. Dead-tuple percentages on tiny tables are noise. `admission_domain_events` has 15,350 dead tuples (11%). Autovacuum is on.

**Connections:** 60 max is adequate at current load (peak supplied 29/60). Pooling is PostgREST + idle authenticator sessions. No connection storm at capture.

**Backups:** WAL-G enabled, daily physical backups present, **PITR disabled**.

**Proposed infra actions (approval required, not performance code):**

1. Expand Production disk before load testing or further import growth. Target headroom ≥ 40% free after WAL.
2. Keep daily backups. Evaluate PITR separately; do not enable it as a substitute for disk headroom.
3. After approval: `ANALYZE` stale admissions tables. Vacuum only if dead-tuple evidence remains after analyze.

**Acceptance:** disk utilization < 70% after expansion; backup job remains successful; no data deletion.

---

## 3. Existing work that must not be duplicated

Already on Production:

- Notifications / memberships RLS InitPlan: `20261217130131`
- Notifications V1 indexes including `notifications_user_inst_unread_idx`
- Academics overview RPC + campus indexes: `20261210130000`
- Admissions perf indexes / aggregation RPCs: `20261216141500`
- Queue-count InitPlan: `20261212113617` (`admissions_p0_queue_counts_and_dup_inbox_initplan`)
- Lead SELECT reader policy with InitPlan institution/reader checks

Present in repo, **not** on Production ledger:

- `20261112110000_users_login_username.sql`
- `20261219120000_admissions_lead_desk_pagination_and_reassignment_history.sql`
- `20261219140000_admissions_lead_desk_queue_counts_rpc.sql`

Lead Desk already uses a compact page select and, when service role is configured, scoped reads. The 3.97 s statement is Command Center, so Lead Desk pagination work is adjacent, not the primary fix.

---

## 4. Application defects vs monitoring / developer errors

| Item | Classification |
|---|---|
| Unread exact count 2,141 × 360 ms | Application + planner/index interaction |
| Command Center 500-row RLS page fetch | Application defect |
| Follow-up work-queue inner-join counts | Application defect |
| Campus overview 2.55 s with 0 students | RLS helper / InitPlan gap |
| Fee discussion `next_action_notes` | Application defect |
| `login_username` missing | Schema drift vs shipped login path |
| `student_profiles.data_class` | Unconfirmed app caller; likely probe/SQL |
| `user_roles.role` | Unconfirmed app caller; likely probe/SQL |
| permission denied on identity tables | Expected anon denial; find the unauthenticated caller, do not grant |
| empty UUID | Application validation defect |
| This investigation’s SQL | Appears in `pg_stat_statements` with Management API comments; exclude from app hotspot lists |

---

## 5. Proposed optimization branch (after approval only)

Suggested branch name: `perf/production-hotspot-package-20261227`

Order:

1. Application: notification unread count cap / skip exact count on refresh.
2. Application: fee-discussion select lists; UUID guards; unauthenticated 401 before table reads.
3. Application + RPC: Command Center population aggregation with existing lead-read access.
4. RPC: follow-up work-queue bucket counts.
5. RLS InitPlan wrap for faculty dashboard helpers, same predicates.
6. Optional approved migration: `login_username` existing file, apply-one.
7. Maintenance: `ANALYZE` admissions tables; disk expansion.
8. Only if QA plans require it: expires-aware unread index.

Out of scope unless separately approved: timeout increases, anon grants, record deletion, Lead Desk index recreation, PITR enablement.

---

## 6. Rollback plan

| Change | Rollback |
|---|---|
| Notification count cap | Revert application commit. No schema rollback. |
| Fee-discussion selects / UUID guards | Revert application commit. |
| Command Center RPC | `DROP FUNCTION` the new RPC; restore previous `loadInstitutionLeads()` page fetch. |
| Follow-up count RPC | `DROP FUNCTION`; restore `countFollowupsForWorkQueue()`. |
| Faculty RLS InitPlan | Reinstall previous policy text from Production `pg_policy` snapshot taken immediately before apply. |
| `login_username` | `DROP INDEX users_login_username_uidx`; `ALTER TABLE users DROP COLUMN login_username`; restore email-only login. Only if username login must be withdrawn. |
| ANALYZE | No rollback required. |
| Disk expansion | Disk size increases are not rolled back; they do not change schema. |

Take a policy/function snapshot before any Production DDL.

---

## 7. Before-and-after benchmarks

Capture on QA first, then Production after approved deploy. Same roles, same campus, same REAL/TEST class.

| Probe | Before (Production, this window) | After target |
|---|---|---|
| Unread count statement | 2,141 calls, 359.83 ms mean, 5,583 ms max | < 50 ms mean, < 250 ms max |
| Inbox list skipTotal | 2,076 calls, 11.92 ms mean | remain < 50 ms mean |
| Command Center lead page | 104 calls, 3,965 ms mean, 7,804 ms max | p95 < 500 ms |
| Lead Desk page | 297 calls, 26.95 ms mean | no regression, p95 < 150 ms |
| Follow-up work-queue count | max 7,806 ms | p95 < 300 ms |
| Campus overview RPC | 17 calls, 2,553 ms mean, 6,532 ms max | < 150 ms mean |
| Statement timeouts / 24h | 7 | 0 |
| Fee `next_action_notes` errors | present | 0 |
| Username login | column missing | succeeds for provisioned usernames |
| Anon identity reads | permission denied | still denied |

Use `extensions.pg_stat_statements` (not `public.pg_stat_statements`) for Production statement metrics.

---

## 8. Isolated QA load test plan

**Target:** QA project `wfjfqrhrvfxhtehipnwv` only.  
**Forbidden:** 100 / 300 / 600 / 1,000 concurrent users against Production `ulfpefapjpglqrqbmgxp` or https://one.issm.in.

Stages, each with REAL and TEST identities, counsellor and admin:

| Concurrent users | Duration | Mix |
|---|---|---|
| 100 | 10 min | login, dashboard, Lead Desk page, notification inbox, work queue |
| 300 | 10 min | same + Command Center source filter |
| 600 | 10 min | same + campus dashboard |
| 1,000 | 10 min | same, watch pool and timeouts |

Pass criteria at 1,000 QA users:

- Error rate < 1% excluding intentional 401/403
- Notification inbox p95 < 400 ms
- Lead Desk page p95 < 500 ms
- Command Center filtered dashboard p95 < 1,000 ms
- Work-queue counts p95 < 500 ms
- Campus overview p95 < 500 ms
- Zero statement timeouts
- Zero REAL/TEST or campus leaks
- QA connections remain below QA `max_connections` with headroom

Stop the stage if timeouts appear or isolation checks fail.

Production remains on the existing 1-VU read-only probe (`04-production-safe-test.js`) until the optimization is approved and deployed.

---

## 9. Risks

- Capping unread badges changes exact 5,050 display to `99+`. History page can still show exact unread if required.
- Command Center RPC must copy current lead-read access, including unassigned visibility and TEST scope. A service-role shortcut without that access object is a security regression.
- Follow-up RPC must keep TEAM vs MY authorization.
- InitPlan rewrites must keep identical policy predicates.
- Applying `login_username` is a real schema change; it is justified only because the login path already queries it.
- Adding `next_action_notes` to fee discussions would hide the caller bug and create a unused column.
- Disk expansion is operational and needs owner approval; it is independent of query fixes.
- Stats since 22 Dec include this investigation’s Management API SQL. Re-baseline after deploy with a clean window if needed.

---

## 10. Decision requested

Approve or reject, item by item:

1. Application notification count reduction  
2. Command Center aggregation RPC  
3. Follow-up work-queue count RPC  
4. Faculty/dashboard RLS InitPlan wrap  
5. Fee-discussion caller fix (no new column)  
6. `login_username` migration apply-one  
7. UUID / unauthenticated request guards  
8. `ANALYZE` stale admissions tables  
9. Production disk expansion  
10. QA 100/300/600/1000 load test after QA deploy  

No Production change will be made until that approval.

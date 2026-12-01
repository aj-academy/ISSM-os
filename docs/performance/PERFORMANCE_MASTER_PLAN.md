# ISSM-OS — Enterprise Performance Master Plan

## 1. Executive Summary & Objective

ISSM-OS is an enterprise academic operations and admissions CRM platform powering a live business school. Staff experience latency across high-frequency workflows: initial authentication, module dashboard loading, lead desk queries, application filtering/search, and placement drive administration.

This master plan establishes the architecture, measurement methodology, prioritized phases, security constraints, and release criteria for transforming ISSM-OS into a sub-second, highly responsive enterprise platform while preserving 100% of existing business rules, multi-tenant isolation, role-based access control, and counsellor data scoping.

---

## 2. Environment & Repository Architecture Verification

### 2.1 Git Status & Branch Lineage
- **Active Branch:** `enterprise_performance_optimization`
- **Current HEAD Commit:** `ac4f883c` (`perf(crm-scale): search parity with canonical B-tree seek, stable pagination tie-breaker and single-pass queue counts`)
- **Completed Optimization Commits:**
  - `30a16c00`: BATCH-01 Request-scoped authentication and shared platform optimization.
  - `e4534b9d`: BATCH-02 Admissions dashboard, lead desk and query scalability optimization.
  - `0d8b9793`: Viewport metadata compliance fix (`themeColor` moved to viewport export).
  - `2a26a432`: BATCH-03 Applications search, filters and memoized reference data optimization.
  - `ac4f883c`: BATCH-CRM-SCALE Lead search parity, canonical B-tree seek, stable pagination tie-breaker, and single-pass queue counts.
- **Remote Tracking:** `origin/main` fetched up to PR #376 (`6caf4000`). Zero conflicting overlaps with Admissions performance code.
- **Recent Upstream Landings on `origin/main`:**
  - PR #373 (`b538b998`): ISSM Notifications V1.
  - PR #370 (`a3d8c62a`): Student Management Full Enhancement.
  - PR #372 (`06ba4f34`): Admissions communication terminal failure deduplication.
  - PR #371 (`b142f532`): Admissions intake minimal release.
  - PR #369 (`037586da`): Lead desk performance optimization & KPI count aggregation.
  - PR #368 (`b42ebdef`): Admissions RBAC corrections for lead assignment and deletion.
  - PR #365 (`4c9e397a`): Nov 23 blocker remediation & Module Admins workspace restoration.
- **Synchronization Policy:** In accordance with Absolute Engineering Rules #2 & #3, no automatic rebasing, resetting, or merging will occur on the active branch without explicit synchronization planning and approval.
- **Production Safety:** Production changes: **NONE**. Direct commits to `main` are strictly forbidden.

### 2.2 Hosting, Network & Infrastructure Topology
- **Application Runtime:** Next.js 16.4.6 (App Router, Turbopack, React 19.3.1, TypeScript 5.9.3, Node v24.12.0)
- **Deployment Platform:** Vercel
- **Configured Vercel Function Region:** `hnd1` (Tokyo, Japan) — defined in `vercel.json` (`"regions": ["hnd1"]`).
- **Database Platform:** Supabase PostgreSQL with Row Level Security (RLS) & Connection Pooling.
- **Verified Database Regions:**
  - **Production Supabase (`ulfpefapjpglqrqbmgxp`):** Verified in `ap-northeast-1` (Tokyo, Japan).
  - **QA Supabase (`wfjfqrhrvfxhtehipnwv`):** Identified in `ap-southeast-2` (Sydney, Australia).
- **Network Latency & Performance Impact:**
  - In Production: Compute in Vercel `hnd1` (Tokyo) and Supabase Production in `ap-northeast-1` (Tokyo) share geographic colocation, minimizing cross-region network delay.
  - In QA: Compute in `hnd1` (Tokyo) communicating with QA Supabase in `ap-southeast-2` (Sydney) incurs inter-region latency.
  - *Note: Reported figures of 120–160 ms latency, 100–350 ms auth overhead, and 3–5s placement delays are classified as UNVERIFIED ESTIMATES until fresh, direct runtime instrumentation is executed.*
- **Supabase Environment Isolation References:**
  - **Production Reference:** `ulfpefapjpglqrqbmgxp`
  - **QA Environment Reference:** `wfjfqrhrvfxhtehipnwv`
  - **Isolation Safeguards:** Automated scripts `scripts/check-supabase-deployment-isolation.mjs` and `scripts/check-qa-runtime-env.mjs` enforce that non-production deployments reject connections to Production Supabase.

---

## 3. Confirmed Architecture & Request Lifecycle

```
[Browser Client]
       │
       ▼ (HTTPS / HTTP2)
[Vercel Serverless Function — Region: hnd1 (Tokyo)]
       │
       ▼
[Edge Proxy / Middleware (src/proxy.ts)]
       ├─ refreshSession() -> supabase.auth.getUser()
       │
       ▼
[App Router Route Handler / Server Component (RSC)]
       ├─ requireAuthenticatedUser() (src/server/authz/require-user.ts)
       │    ├─ supabase.auth.getUser() (Request-scoped React cache)
       │    ├─ SELECT users (with bounded retries)
       │    ├─ SELECT user_roles
       │    └─ SELECT user_module_roles
       │
       ├─ Module Authorization (e.g. requireAdmissionsUser())
       │    ├─ user_module_access verification
       │    └─ Staff membership lookup
       │
       ▼
[Domain Services: Admissions / Academics / Placements]
       └─ Supabase PostgreSQL (PostgREST + RLS evaluation per row)
       │
       ▼
[Streamed RSC Payload / JSON] ──► [Client Hydration & Interaction]
```

---

## 4. Source-Code Confirmed Hotspots (Pending Live Baseline Measurement)

1. **Authentication Multi-Query Flow:**
   - Files: `src/proxy.ts`, `src/server/db/middleware-client.ts`, `src/server/authz/require-user.ts`, `src/server/authz/modules.ts`.
   - Pattern: Edge session refresh runs `getUser()`, followed by RSC `requireAuthenticatedUser()` running `getUser()`, `users`, `user_roles`, `user_module_roles`, and `listAuthorizedModules()` querying `user_module_access`.
2. **Placements Dashboard Aggregations:**
   - File: `src/server/services/placement/dashboard-summary.ts`.
   - Pattern: 29+ `countExact` calls followed by in-memory calculation on up to 5,000 fetched rows.
3. **Admissions Search & Journey-Derived Filtering:**
   - Files: `src/server/services/admissions/applications.ts`, `src/lib/admissions/application-search.ts`.
   - Pattern: Evaluating dynamic journey round stages across satellite tables requires snapshot scans.
4. **Assessment & Interview Settle Latency:**
   - Files: `src/server/services/admissions/assessment-attempts.ts`, `src/server/services/admissions/interviews.ts`.
   - Pattern: Unwindowed attempt scans across test records delaying secondary KPI settlement.

---

## 5. Absolute Engineering & Security Boundaries

1. **No RLS or Access Control Bypass:** RLS policies, institution tenant separation, and counsellor assigned-only isolation will NEVER be disabled or weakened for performance.
2. **No Secret Leakage:** Service-role keys (`SUPABASE_SECRET_KEY`) must never be leaked to client bundles or edge runtime headers.
3. **Multi-Tenant Cache Safety:** No shared cross-tenant in-memory caching. Cache keys must always be scoped strictly by `(institution_id, user_id, role)`.
4. **Environment Separation:** Strict enforcement: zero production migrations without approval; all benchmarks executed in isolated QA (`wfjfqrhrvfxhtehipnwv`).
5. **Non-Breaking Functionality:** Existing user interfaces, workflows, table structures, and features must remain completely intact.

---

## 6. Revised Implementation Batches (12 Batches)

- **BATCH-00: Environment Recovery and Fresh Baseline** (Completed)
- **BATCH-01: Request-Scoped Authentication and Platform Optimization** (Completed — `30a16c00`)
- **BATCH-02: Admissions Dashboard and Leads Loading Optimization** (Completed — `e4534b9d`)
- **BATCH-03: Applications Search, Filters and Database Pagination** (Completed — `2a26a432`)
- **BATCH-CRM-SCALE: Enterprise 50L CRM Architecture & 2L Bulk Import Engine** (Architecture Authorized — Implementation Paused Pending Migration Approval)
- **BATCH-04: Application and Lead Profile Independent Loading** (Temporarily Paused)
- **BATCH-05: Assessments and Interviews Optimization** (Pending)
- **BATCH-06: Placements Dashboard and Aggregation Optimization** (Pending)
- **BATCH-07: Academics and Remaining Module Optimization** (Pending)
- **BATCH-08: Frontend, Cache and Infrastructure Optimization** (Pending)
- **BATCH-09: Enterprise Concurrency, Security and Regression Testing** (Pending)
- **BATCH-10: Controlled Production Release** (Pending)

---

## 7. Performance Acceptance Targets

| Workflow / Metric | Historical Evidence (Nov 14) | Target p50 | Target p95 | 50L Scale Target p95 |
|---|---|---|---|---|
| Login to Usable Dashboard | UNVERIFIED ESTIMATE | < 1.2 s | < 2.5 s | < 2.5 s |
| Dashboard Essential Content | UNVERIFIED ESTIMATE | < 800 ms | < 2.0 s | < 2.0 s |
| Leads Workspace List | 330 ms p50 / 426 ms p95 (hist.) | < 600 ms | < 1.5 s | < 1.5 s |
| Mobile Number Search | 379 ms (0 scale) / 4,335 ms (10k scale) | < 300 ms | < 500 ms | < 500 ms |
| Lead Number Search | 392 ms (0 scale) / 5,010 ms (10k scale) | < 300 ms | < 500 ms | < 500 ms |
| Lead Name Search | 389 ms (0 scale) / 4,324 ms (10k scale) | < 400 ms | < 800 ms | < 800 ms |
| Applications List & Status Filters | 2,984 ms p50 / 3,645 ms p95 (hist.) | < 700 ms | < 1.5 s | < 1.5 s |
| Search & Filtering | 3,192 ms p50 / 3,595 ms p95 (hist.) | < 400 ms | < 800 ms | < 800 ms |
| Keyset Pagination (Page N) | 395 ms (0 scale) / 586 ms (10k scale) | < 400 ms | < 800 ms | < 800 ms |
| Lead Profile View | UNVERIFIED ESTIMATE | < 700 ms | < 1.5 s | < 1.5 s |
| Warm Cached Navigation | 140 ms p50 / 257 ms p95 (hist.) | < 200 ms | < 500 ms | < 500 ms |
| Interaction Feedback (Click/Tab) | 3.9 ms p50 / 9.1 ms p95 (hist.) | < 50 ms | < 100 ms | < 100 ms |
| Largest Contentful Paint (LCP) | UNVERIFIED ESTIMATE | < 1.8 s | < 2.5 s | < 2.5 s |
| Interaction to Next Paint (INP) | UNVERIFIED ESTIMATE | < 100 ms | < 200 ms | < 200 ms |
| Cumulative Layout Shift (CLS) | < 0.1 | < 0.05 | < 0.1 | < 0.1 |

---

## 8. Enterprise CRM Scalability Architecture (50 Lakh Leads & 2 Lakh Bulk Import Engine)

### 8.1 Critical Architecture Assessment (Current vs Required)
1. **Bulk Import Readiness for 2 Lakh (2,00,000) Leads: STRICT NO-GO on Current Engine**
   - **File Upload Limits:** `src/server/services/imports/parse-file.ts` enforces `MAX_BYTES = 2MB` and `MAX_ROWS = 2,000`. Files exceeding 2,000 rows throw an explicit validation exception (`assertWithinRowLimit`).
   - **Vercel Serverless Function Limit:** Vercel edge/serverless enforces a strict 4.5 MB request body limit. A 2,00,000-row CSV file is 25–40 MB uncompressed, immediately failing with HTTP 413 Payload Too Large.
   - **Sequential Row Processing Bottleneck:** `src/server/services/admissions/lead-import-chunks.ts` processes rows sequentially via PostgREST. With 6 round-trips per row (phone dedupe, email dedupe, source lookup, assignment rules, lead insert, event log), 2,00,000 rows generate 1,200,000 HTTP queries. Across inter-region latency (~150 ms RTT), this requires 50+ hours of continuous processing, guaranteeing client timeouts and lease drops.
   - **Write Amplification:** `admission_leads` currently has 32 indexes (including multiple trigram indexes). Inserting rows one-by-one triggers 32 index tree updates per row.

2. **Database Scalability for 50 Lakh (50,00,000) Leads: STRICT NO-GO on Current Architecture**
   - **Offset Pagination Degradation:** Current `range(from, from + limit)` with `ORDER BY created_at DESC` degrades from 0.05 ms at page 1 to over 3,500 ms at page 10,000 (offset 2,50,000) because PostgreSQL must scan and discard hundreds of thousands of index tuples.
   - **Exact Count Bottleneck:** Dashboard and filter bars invoke `select('id', { count: 'exact', head: true })`. At 50 lakh rows, every exact count takes 500 ms to 3,500 ms. Concurrent staff dashboard loads will exhaust database CPU and connection pools.
   - **Scalability Empirical Proof:** At only 10,000 leads in QA (`scripts/qa/scalability-benchmark-results.json`), Lead Desk composite latency degraded from 1,717 ms to 9,691 ms p50 / 10,674 ms p95; KPI query degraded from 383 ms to 4,540 ms; mobile search degraded from 379 ms to 4,335 ms. At 50 lakh rows (500x larger), queries without architectural overhaul will completely time out (>30s).

### 8.2 Recommended 2 Lakh Bulk Import Architecture
```
[User Browser]
       │ 1. Request Signed Upload URL
       ▼
[Next.js Server Action / Route Handler] ── (Generates pre-signed S3/Supabase Storage URL)
       │
       ▼ 2. Direct Upload to Supabase Storage Bucket ('lead-imports/') [Bypasses Vercel 4.5MB limit]
[Supabase Storage Object]
       │
       ▼ 3. Trigger Asynchronous Import Task (Worker / pg_cron / Edge Function)
[Unlogged Staging Table: stg_admission_lead_import_rows]
       ├─ Direct streaming CSV COPY / batch insert (5,000 rows/batch)
       ├─ SQL-based validation (E.164 phone format, RFC email, required fields)
       ├─ Internal file deduplication via ROW_NUMBER() OVER (PARTITION BY mobile_canonical)
       ├─ Bulk cross-table deduplication via LEFT JOIN admission_leads ON mobile_canonical
       └─ Bulk Round-Robin Counsellor Assignment in SQL window function
       │
       ▼ 4. Set-Based Bulk Insertion
[Core admission_leads Table] ── (Batched INSERT INTO ... SELECT ... 5,000 rows/chunk)
       │
       ▼ 5. Incremental KPI & Audit Summary Update
[admission_lead_queue_counters] ── (O(1) Atomic Counter Increments)
```

### 8.3 Recommended 50 Lakh Database & Search Architecture
1. **Declarative Range Partitioning:**
   - Partition `admission_leads` by `created_at` (Yearly or Quarterly range partitions) or `institution_id`.
   - Keeps the active working set (current academic year / recent leads) entirely within RAM buffer cache (working memory).
2. **Partial & Composite B-Tree Indexes:**
   - Eliminate redundant full-table indexes.
   - Replace full-table trigrams with targeted partial indexes:
     - `CREATE INDEX idx_leads_canonical_phone ON admission_leads(mobile_canonical) WHERE deleted_at IS NULL;`
     - `CREATE INDEX idx_leads_email_lower ON admission_leads(lower(email)) WHERE deleted_at IS NULL;`
     - `CREATE INDEX idx_leads_lead_number ON admission_leads(lead_number) WHERE deleted_at IS NULL;`
     - `CREATE INDEX idx_leads_counsellor_status_created ON admission_leads(counsellor_id, status, created_at DESC) WHERE deleted_at IS NULL;`
     - `CREATE INDEX idx_leads_institution_status_created ON admission_leads(institution_id, status, created_at DESC) WHERE deleted_at IS NULL;`
3. **Deterministic Keyset (Cursor-Based) Pagination:**
   - Replace `OFFSET` with keyset comparison:
     `WHERE (created_at, id) < (cursor_created_at, cursor_id) ORDER BY created_at DESC, id DESC LIMIT 50;`
   - O(1) query time (<5 ms) whether retrieving page 1 or page 50,000.
   - Provide bounded offset pagination (max offset 1,000) for standard search UIs, with cursor pagination for continuous triage.
4. **Trigger-Maintained Incremental KPI Summary Tables:**
   - Create summary table `admission_lead_queue_counters (institution_id, counsellor_id, status, queue_type, count, updated_at)`.
   - Maintain counts via lightweight AFTER INSERT/UPDATE/DELETE triggers.
   - Dashboard KPI retrieval becomes an `O(1)` index seek (`SELECT count FROM admission_lead_queue_counters WHERE ...`), executing in <2 ms instead of a 3-second full-table aggregate scan.

---

## 9. Infrastructure Capacity Planning & Sizing Matrix

### 9.1 Sizing Projections Across Growth Stages

| Resource Metric | 2 Lakh (200k) Leads | 10 Lakh (1M) Leads | 25 Lakh (2.5M) Leads | 50 Lakh (5M) Leads |
|---|---|---|---|---|
| **Raw Lead Table Data** | ~400 MB | ~2.0 GB | ~5.0 GB | ~10.0 GB |
| **Indexes (Optimized Partial)** | ~300 MB | ~1.5 GB | ~3.8 GB | ~7.5 GB |
| **CRM Activity, Follow-ups & Notes** | ~600 MB | ~3.0 GB | ~7.5 GB | ~15.0 GB |
| **Total Database Footprint** | ~1.3 GB | ~6.5 GB | ~16.3 GB | ~32.5 GB |
| **Active Working Set (RAM Target)** | 4 GB | 8 GB | 16 GB | 32 GB |
| **Supabase Compute Tier Recommended** | Medium / Large | Large / XL | XL / 2XL | 4XL (16 vCPU / 64 GB RAM) |
| **Estimated Supabase Monthly Cost** | \$50 – \$110/mo | \$110 – \$210/mo | \$210 – \$450/mo | \$450 – \$900/mo |
| **Vercel Hosting Tier** | Pro (\$20/seat) | Pro (\$20/seat) | Enterprise | Enterprise |
| **Recommended Pool Size (PgBouncer)** | 25 connections | 50 connections | 100 connections | 150 connections |

---

## 10. Staged Scalability Testing Strategy

1. **Stage 1 (10,000 Leads):** Re-validate baseline and query plans against current schema. (Completed in QA — 10.6s hotspot identified).
2. **Stage 2 (50,000 Leads):** Measure unlogged staging batch import and keyset pagination boundaries.
3. **Stage 3 (2,00,000 Leads):** Execute full 2L synthetic bulk import test in isolated load environment; verify memory, autovacuum behavior, zero lock escalation, and worker lease renewal.
4. **Stage 4 (10,00,000 Leads):** Benchmark trigger-maintained KPI counter accuracy and partial trigram search performance.
5. **Stage 5 (50,00,000 Leads):** Execute concurrent user load tests (10, 25, 50, 100 users) simulating active counsellor updates during ongoing imports. Validate all SLA p95 targets (<500 ms search, <800 ms filters, <1.5s Lead Desk).

---

## 11. Data Protection, RLS Isolation & Failure Recovery Runbook

1. **Multi-Tenant & Counsellor Data Isolation:**
   - All partition tables automatically inherit core RLS policies.
   - Lead scoping strictly enforced:
     - Counsellors: `WHERE counsellor_id = auth.uid() OR status = 'UNASSIGNED'`
     - Admins: Scoped strictly by `institution_id = current_app_user_institution_id()`
2. **Bulk Import Rollback & Reconciliation:**
   - Every import batch assigns a unique `import_batch_id` foreign key.
   - Single-transaction atomic rollback RPC:
     `DELETE FROM admission_leads WHERE import_batch_id = p_batch_id;`
     (Decrements incremental KPI counters atomically).
   - Incomplete or failed batches export exact rejected row indices with specific validation failure reasons (e.g. `INVALID_PHONE_FORMAT`, `DUPLICATE_IN_CRM`).
3. **Zero Notification Dispatch Guard:**
   - Explicit session variable `SET LOCAL app.suppress_notifications = 'true';` during bulk import ensures zero automated WhatsApp/SMS/Email triggers during import execution.

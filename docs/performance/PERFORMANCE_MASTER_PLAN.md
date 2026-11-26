# ISSM-OS — Enterprise Performance Master Plan

## 1. Executive Summary & Objective

ISSM-OS is an enterprise academic operations and admissions CRM platform powering a live business school. Staff experience latency across high-frequency workflows: initial authentication, module dashboard loading, lead desk queries, application filtering/search, and placement drive administration.

This master plan establishes the architecture, measurement methodology, prioritized phases, security constraints, and release criteria for transforming ISSM-OS into a sub-second, highly responsive enterprise platform while preserving 100% of existing business rules, multi-tenant isolation, role-based access control, and counsellor data scoping.

---

## 2. Environment & Repository Architecture Verification

### 2.1 Git Status & Branch Lineage
- **Active Branch:** `enterprise_performance_optimization`
- **Current HEAD Commit:** `861fe6e69b6fca545e569a02acf34f85271fd860`
- **Remote Tracking:** `origin/main` at `b538b9980024f41b130b2a173a0180f9f066edcd` (Ahead: 0, Behind: 48 commits).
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

## 6. Revised Implementation Batches (11 Batches)

- **BATCH-00: Environment Recovery and Fresh Baseline** (Active)
- **BATCH-01: Request-Scoped Authentication and Platform Optimization**
- **BATCH-02: Admissions Dashboard and Leads Loading Optimization**
- **BATCH-03: Applications Search, Filters and Database Pagination**
- **BATCH-04: Application and Lead Profile Independent Loading**
- **BATCH-05: Assessments and Interviews Optimization**
- **BATCH-06: Placements Dashboard and Aggregation Optimization**
- **BATCH-07: Academics and Remaining Module Optimization**
- **BATCH-08: Frontend, Cache and Infrastructure Optimization**
- **BATCH-09: Enterprise Concurrency, Security and Regression Testing**
- **BATCH-10: Controlled Production Release**

---

## 7. Performance Acceptance Targets

| Workflow / Metric | Historical Evidence (Nov 14) | Target p50 | Target p95 |
|---|---|---|---|
| Login to Usable Dashboard | UNVERIFIED ESTIMATE | < 1.2 s | < 2.5 s |
| Dashboard Essential Content | UNVERIFIED ESTIMATE | < 800 ms | < 2.0 s |
| Leads Workspace List | 330 ms p50 / 426 ms p95 (hist.) | < 600 ms | < 1.5 s |
| Applications List & Status Filters | 2,984 ms p50 / 3,645 ms p95 (hist.) | < 700 ms | < 1.5 s |
| Search & Filtering | 3,192 ms p50 / 3,595 ms p95 (hist.) | < 400 ms | < 800 ms |
| Warm Cached Navigation | 140 ms p50 / 257 ms p95 (hist.) | < 200 ms | < 500 ms |
| Interaction Feedback (Click/Tab) | 3.9 ms p50 / 9.1 ms p95 (hist.) | < 50 ms | < 100 ms |
| Largest Contentful Paint (LCP) | UNVERIFIED ESTIMATE | < 1.8 s | < 2.5 s |
| Interaction to Next Paint (INP) | UNVERIFIED ESTIMATE | < 100 ms | < 200 ms |
| Cumulative Layout Shift (CLS) | < 0.1 | < 0.05 | < 0.1 |

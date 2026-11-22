# Remaining P0 / P1 Issues — Handover Blocker Resolution

**Date:** 2026-11-22  
**Baseline SHA:** `861fe6e6`

## Confirmed findings (re-verified)

### P0 — Staff Team Access (operational, not a security bug)

| Item | Detail |
|---|---|
| Symptom | Staff Admissions Admin → `/admissions/team` → Access Denied |
| Root cause | **Intentional.** `canManageAdmissionsTeam` requires Global Super Admin **or** Admissions **Module Admin**. Staff role `ADMISSIONS_ADMIN` is excluded by design. |
| Code | `src/lib/admissions/access.ts`, `guardAdmissionsSuperAdminRoute()` on `team/page.tsx` |
| QA evidence | Was **0** Module Admins for Admissions; Module Admins workspace was orphaned (component unused). |
| Fix type | **Ops + code:** restore `/super-admin/users?category=module-admins` workspace; assign ≥1 Admissions Module Admin. Do **not** weaken RBAC for staff Admissions Admin. |
| Code clarity | Error message updated to say “Module Admin” (was misleading “Admissions Admin”). |
| Status | **QA resolved 2026-11-22** — assigned `admissions-admin-ui@issm.test`; Team Access PASS with **+ Add Staff**. Production still needs the same ops step. Invite-email→activate E2E still pending Auth SMTP proof. |

### P1 — Production email FAILED jobs (12)

| Category | Count | Messages | Recency |
|---|---|---|---|
| CONFIG_ERROR | 7 | `Email provider is not configured.` | 2026-10-04 → 2026-10-10 (**historical**) |
| INVALID_DATA | 4 | Missing template vars `counsellor_name` / `programme_name` | Oct 4 + **Nov 19** |
| INVALID_DATA | 1 | `TEST scope cannot send live messages.` | **2026-11-20** (intentional TEST guard) |

| Item | Detail |
|---|---|
| Still occurring? | Provider-not-configured failures appear **stopped** (39 SENT proves live send works). Template-variable and TEST-scope failures still possible. |
| Action | Do **not** bulk-resend. Fix template variable mapping for counsellor/programme; train staff not to send TEST-scoped jobs live; monitor Email Center for new FAILED. |
| Production changes | None (read-only). |

### P1 — QA email backlog

| Item | Detail |
|---|---|
| State | 4× PENDING (attempt 0), 1× PROCESSING (stuck since Oct, claim token held) |
| Root cause | QA workers not draining this queue (GHA workers target Production `ADMISSIONS_APP_URL`). |
| Action | Optional QA-only worker invoke against QA app URL; clear/expire zombie PROCESSING job in QA only. Not a Production blocker. |

### P1 — QA PostgREST 403 (reclassified)

| Item | Detail |
|---|---|
| Symptom | Service-role REST HEAD on some tables returned 403 |
| Root cause | Missing `GRANT … TO service_role` on some QA tables (hint on `user_module_roles`). |
| App impact | **Authenticated role works** for interviews/offers/docs/leads (200). E2E via browser is not blocked by this. |
| Action | Optional QA grant migration later. Do **not** disable RLS. Do **not** change Production grants for this. |

### P1 — QA Preview unhealthy

| Item | Detail |
|---|---|
| Cause | Selective `vercel-ignore-build.mjs` allowlist; latest Preview deploy failed; no current main-equivalent Preview |
| Workaround | Local QA-bound server on `:3010` + Supabase QA `wfjfqrhrvfxhtehipnwv` used for verification |
| Action | Owner may allowlist a dedicated handover Preview branch **with QA env only** |

## Deferred P2

- Payment collection (not implemented; manual fee discussion)
- Counselling calendar / conflict engine (discussion queue only)
- Team workspace hydration warning observed in QA
- Interview overlap prevention
- Institution timezone missing on student dashboard

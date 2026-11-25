# REAL/TEST isolation boundary (2026-11-16, updated 2026-11-18)

**Status:** Partial. Account-classification and migration-safety corrections prepared locally; **not applied** to Production or shared QA.

## 1. Evidence-based 3-state identity model (`20261116180000` + `20261116190000`)

| State | Meaning | Migration & RLS behavior |
|-------|---------|--------------------------|
| `UNKNOWN` | Default for existing and newly created accounts before provenance verification | Not auto-promoted to `REAL`. Visible to non-`TEST` sessions so existing QA/Production users are not disrupted during staged rollout; blocked from student login-link confirmation and automation live sends unless verified parent/party is `REAL`. |
| `REAL` | Confirmed institutional account (`data_class_evidence` in `INSTITUTIONAL_ROSTER`, `USER_PROVISIONING`, `ADMIN_VERIFIED`) | Enrolled in the institution's `REAL` scope in `data_scope_memberships`. Counted in GSA verified-REAL metrics and eligible for live external communications. |
| `TEST` | Confirmed developer/fixture account (`data_class_evidence` in `PROVISION_MANIFEST`, `SEED_SCRIPT`, `ADMIN_VERIFIED`) | Enrolled in a private per-owner `TEST` scope in `data_scopes` / `data_scope_memberships`. Strictly isolated from `REAL` and `UNKNOWN` identities and operational rows; blocked from all live email and WhatsApp sends. |

- **No email-pattern auto-backfill:** `20261116180000` no longer runs `UPDATE public.users SET data_class = 'TEST' WHERE lower(email) LIKE '%@issm.test'...`. Email suffixes are never treated as proof of account ownership in DDL migrations.
- **Provenance constraint & audit:** `users_data_class_evidence_check` requires `data_class_evidence` whenever `data_class IN ('REAL', 'TEST')`. `public.classify_user_data_class(...)` records `data_class_evidence`, `data_class_verified_at`, `data_class_verified_by`, and writes an immutable `USER_DATA_CLASS_CLASSIFIED` row to `public.audit_logs`.
- **Identity RLS (`20261116190000`):** `public.identity_data_class_visible(target_data_class)` ensures `TEST` sessions read only `TEST` rows (and self), while `REAL` and `UNKNOWN` sessions read non-`TEST` rows and never read `TEST` rows.

## 2. Scope registry & `FORCE RLS` safety (`20261116210000`)

- `public.data_scopes` and `public.data_scope_memberships` keep `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` with explicit `REVOKE INSERT, UPDATE, DELETE FROM public, anon, authenticated`.
- Non-recursive `SELECT` policies (`data_scopes_select_visible` and `data_scope_memberships_select_own_or_gsa`) allow active users to inspect their own scope memberships and GSA to inspect institutional scopes without recursive policy evaluation or `FORCE RLS` lockouts.
- Only confirmed `u.data_class = 'REAL'` accounts are seeded into the institutional `REAL` scope membership (`UNKNOWN` rows are excluded).
- Trigger `users_sync_data_scope_membership` (`public.sync_user_data_scope_membership()`) automatically creates/updates scope memberships when accounts are classified after migration.

## 3. Operational scope guard (`20261116220000`)

- Adds nullable `scope_id uuid references public.data_scopes (id)` and partial index `<tbl>_data_scope_idx` (avoiding collision with existing academic `*_scope_idx` indexes) across operational tables in Admissions, Academics, Placements, Notifications, and HR.
- Trigger `public.operational_row_assign_and_guard_scope()` automatically assigns `new.scope_id := public.current_app_user_default_scope_id()` on authenticated `INSERT` (`TEST` -> private `TEST` scope, `REAL` -> institutional `REAL` scope, `UNKNOWN` -> `NULL`), blocks authenticated clients from mutating a non-null `old.scope_id`, and blocks `TEST` actors from updating unclassified (`old.scope_id IS NULL`) institutional records.
- `public.operational_scope_visible(scope_id)` allows non-`TEST` (`REAL` and `UNKNOWN`) sessions to read unclassified (`NULL`) rows and institutional `REAL` scope rows while restricting `TEST` sessions strictly to their own `TEST` scope memberships.

## 4. Initial REAL Administrator Bootstrap Procedure (`20261116180000`)

Because `20261116180000` defaults all existing `public.users.data_class` rows to `'UNKNOWN'` and `classify_user_data_class()` requires a caller with `data_class = 'REAL'` when invoked from an authenticated session, the **first** legitimate institutional Global Super Admin is bootstrapped via `public.bootstrap_first_real_global_super_admin(p_user_id, p_evidence, p_reason)`:

1. **Execution context**: Must run in Supabase SQL Editor (`session_user in ('postgres', 'supabase_admin')` with `auth.uid() is null`) or via a server-only `service_role` script (`auth.role() = 'service_role'` and `auth.uid() is null`). Direct `anon` and `authenticated` execution is revoked and rejected (`BOOTSTRAP_PRIVILEGED_CONTEXT_REQUIRED`).
2. **One-time per-institution lock**: Locks the target `public.institutions` row (`FOR UPDATE`) and verifies zero active `REAL` Global Super Admins exist in that institution (`BOOTSTRAP_ALREADY_COMPLETED`).
3. **Target guards**:
   - Target user must be `ACTIVE` and currently `data_class = 'UNKNOWN'` (`BOOTSTRAP_TARGET_MUST_BE_UNKNOWN` — blocks `TEST` accounts).
   - Target email must not match synthetic patterns (`%@issm.test`, `%.issm.test`, `%@issm.example`, `%@pending-email.issm.invalid`, `%.issm.invalid` -> `SYNTHETIC_EMAIL_CANNOT_BE_REAL`).
   - Target user must hold an active `GLOBAL_SUPER_ADMIN` or `SUPER_ADMIN` role in `public.user_roles` (`BOOTSTRAP_TARGET_MUST_HOLD_GSA_ROLE`).
   - Requires `p_evidence in ('INSTITUTIONAL_ROSTER', 'ADMIN_VERIFIED')` and `length(btrim(p_reason)) >= 10`.
4. **Target-bound trigger guard & audit**: Delegates to `public.classify_user_data_class(...)`, which binds `issm.data_class_write = '1'` and `issm.data_class_write_target = p_user_id::text` (checked by `users_guard_data_class()`), updates `public.users`, resets both GUC settings immediately, and inserts an immutable `USER_DATA_CLASS_CLASSIFIED` record into `public.audit_logs`.
5. **Recovery if wrong user is classified**: Run `select public.classify_user_data_class('<user_uuid>'::uuid, 'UNKNOWN', null, 'REVERT: <reason>');` from SQL Editor / `service_role` to reset the user to `'UNKNOWN'`, remove any scope membership via `sync_user_data_scope_membership()`, and append an audit log entry.

## 5. QA 38-User Read-Only Classification Worksheet (`wfjfqrhrvfxhtehipnwv`)

| Source Manifest / Script | Known Emails (38 total across repo scripts; 24 in QA match synthetic email patterns) | Target Class | Required `data_class_evidence` |
|---|---|---|---|
| `scripts/provision-dev-identities.mjs` (`UI_IDENTITIES`, 10) | `gsa-ui@issm.test`, `academics-admin-ui@issm.test`, `academics-coordinator-ui@issm.test`, `academics-faculty-ui@issm.test`, `academics-student-ui@issm.test`, `admissions-admin-ui@issm.test`, `admissions-officer-ui@issm.test`, `placements-admin-ui@issm.test`, `placements-coordinator-ui@issm.test`, `placements-student-ui@issm.test` | `TEST` (only when UUID + email match verified in QA) | `PROVISION_MANIFEST` |
| `scripts/provision-dev-identities.mjs` (`SECURITY_IDENTITIES`, 8) | `security-gsa@issm.test`, `security-coordinator-a@issm.test`, `security-coordinator-b@issm.test`, `security-faculty-a@issm.test`, `security-faculty-b@issm.test`, `security-student-a@issm.test`, `security-student-b@issm.test`, `security-inactive-student@issm.test` | `TEST` (only when UUID + email match verified in QA) | `PROVISION_MANIFEST` |
| `scripts/provision-admissions-uat-identities.mjs` (4) | `admissions-counsellor-ui@issm.test`, `admissions-manager-ui@issm.test`, `admissions-reviewer-ui@issm.test`, `admissions-panel-ui@issm.test` | `TEST` (only when UUID + email match verified in QA) | `PROVISION_MANIFEST` |
| `scripts/provision-must-campus-qa.mjs` (4) | `must-academics-admin-ui@issm.test`, `must-academics-coordinator-ui@issm.test`, `must-academics-faculty-ui@issm.test`, `must-academics-student-ui@issm.test` | `TEST` (only when UUID + email match verified in QA) | `PROVISION_MANIFEST` |
| `scripts/seed-academics-client-review-demo.mjs` (12) | `ananya.krishnan.demo@issm.example`, `rahul.menon.demo@issm.example`, `sneha.nair.demo@issm.example`, `vikram.iyer.demo@issm.example`, `meera.joseph.demo@issm.example`, `arjun.pillai.demo@issm.example`, `divya.thomas.demo@issm.example`, `karthik.ramesh.demo@issm.example`, `lakshmi.devi.demo@issm.example`, `nikhil.george.demo@issm.example`, `priya.sebastian.demo@issm.example`, `sanjay.varma.demo@issm.example` | `TEST` (only when UUID + register number `CR-*` match verified in QA) | `SEED_SCRIPT` |
| Institutional owner / staff / student accounts in QA | Verified against official college roster + role/profile bindings | `REAL` | `INSTITUTIONAL_ROSTER` or `ADMIN_VERIFIED` |
| Unmatched / ambiguous QA accounts | Any of the 38 QA accounts not positively matched to a script manifest or official institutional roster | `UNKNOWN` (leave untouched) | `NULL` |

## 6. Phased historical-record classification & backfill design

1. **Phase 1 — Schema & Guard Deployment (Non-Disruptive):** Apply `20261116180000` through `20261116220000` in exact version order on QA after pre-migration logical snapshot and backup verification. Existing users default to `UNKNOWN` and existing operational rows remain `scope_id = NULL`. Legitimate non-`TEST` workflows continue without lockout.
2. **Phase 2 — Initial REAL Admin Bootstrap & Evidence-Based Account Classification:** Bootstrap the first legitimate institutional Global Super Admin via `public.bootstrap_first_real_global_super_admin(...)`, then classify verified developer/fixture accounts (`PROVISION_MANIFEST` / `SEED_SCRIPT`) to `TEST` and verified institutional staff/students (`INSTITUTIONAL_ROSTER` / `ADMIN_VERIFIED`) to `REAL` via `public.classify_user_data_class(...)`. Leave ambiguous accounts `UNKNOWN`.
3. **Phase 3 — Deterministic Operational Row Backfill:** Backfill `scope_id` to owner `TEST` scopes only for operational rows with deterministic provenance (`DEMO_*` placement codes, `DEV-UAT` seed tags, or rows created exclusively by confirmed `TEST` user IDs). Backfill `REAL` `scope_id` only for rows tied to verified `REAL` institutional cycles/programmes/users. Leave ambiguous historical rows `scope_id = NULL` until human review.

## 7. Remaining privileged / service-role / storage / reporting gaps

- **Service-role callers (`createServiceRoleClient`):** Bypass PostgreSQL RLS across admissions intake/webhooks, application forms, document upload portals, manual email composer, vendor portal, and placement JD/offer letter services. Outbound email and WhatsApp workers enforce `liveDeliveryDecision` / `communicationDeliveryDecision`, and `src/server/identity/scope-guard.ts` provides `assertSameDataClass`, `assertIdentityVisibleToActor`, `assertScopedReadAllowed`, and `assertScopedWriteAllowed`, which must be wired into remaining service-role mutation and read endpoints.
- **`SECURITY DEFINER` RPCs:** Table trigger `operational_row_assign_and_guard_scope()` now blocks cross-scope `INSERT`, `UPDATE`, and `DELETE` even inside `SECURITY DEFINER` write RPCs when called by an `authenticated` user (`auth.role() = 'authenticated'`), and `placement_current_student_identity_id()` (`20261116212000`) enforces matching verified `data_class` between linked student logins. However, `SECURITY DEFINER` **read** RPCs bypass table `SELECT` RLS unless they explicitly filter by `operational_scope_visible(scope_id)` or `identity_data_class_visible`.
- **Storage (`storage.objects`) & Platform Data / Reports:** `storage.objects` policies (12 policies) and `getPlatformDataOverview()` / placement & admissions exports do not yet filter by `scope_id` or `data_class`.


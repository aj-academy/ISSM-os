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

## 4. Phased historical-record classification & backfill design

1. **Phase 1 — Schema & Guard Deployment (Non-Disruptive):** Apply `20261116180000` through `20261116220000` on QA after backup restore verification. Existing users default to `UNKNOWN` and existing operational rows remain `scope_id = NULL`. Legitimate non-`TEST` workflows continue without lockout.
2. **Phase 2 — Evidence-Based Account Classification:** Classify verified developer/fixture accounts (`PROVISION_MANIFEST` / `SEED_SCRIPT` / `ADMIN_VERIFIED`) to `TEST` and verified institutional staff/students (`INSTITUTIONAL_ROSTER` / `ADMIN_VERIFIED`) to `REAL` via `public.classify_user_data_class(...)`.
3. **Phase 3 — Deterministic Operational Row Backfill:** Backfill `scope_id` to owner `TEST` scopes only for operational rows with deterministic provenance (`DEMO_*` placement codes, `DEV-UAT` seed tags, or rows created exclusively by confirmed `TEST` user IDs). Backfill `REAL` `scope_id` only for rows tied to verified `REAL` institutional cycles/programmes/users. Leave ambiguous historical rows `scope_id = NULL` until human review.

## 5. Remaining privileged / service-role / storage / reporting gaps

- **Service-role callers (`createServiceRoleClient`):** Bypass PostgreSQL RLS across admissions intake/webhooks, application forms, document upload portals, manual email composer, vendor portal, and placement JD/offer letter services. Outbound email and WhatsApp workers enforce `liveDeliveryDecision` / `communicationDeliveryDecision`, and `src/server/identity/scope-guard.ts` provides `assertSameDataClass`, `assertIdentityVisibleToActor`, `assertScopedReadAllowed`, and `assertScopedWriteAllowed`, which must be wired into remaining service-role mutation and read endpoints.
- **`SECURITY DEFINER` RPCs:** Placement, Admissions, Academics, Timetable, and Data Protection RPCs execute as definer and bypass table RLS unless they explicitly check `operational_scope_visible(scope_id)` or `identity_data_class_visible`. (`placement_current_student_identity_id()` in `20261116212000` now enforces matching verified `data_class` between linked users.)
- **Storage (`storage.objects`) & Platform Data / Reports:** `storage.objects` policies (12 policies) and `getPlatformDataOverview()` / placement & admissions exports do not yet filter by `scope_id` or `data_class`.


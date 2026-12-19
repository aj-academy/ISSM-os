# Draft PR Plan: ISSM Notifications V1 (`feature/issm-notifications-v1`)

## 1. Feature Architecture
Centralized, server-authoritative notification system for ISSM Admissions & Operations built on top of the existing notification/email foundation:

```text
ISSM Business Event / Outbox / Scheduled IST Sweep
  │
  ▼
Authorized Event Translator (`admissions-events.ts`)
  ├── Validates institution & active staff/role recipients
  └── Resolves safe deep-link target & category
  │
  ▼
Centralized Dispatcher (`service.ts#dispatchNotificationEvent`)
  ├── Gated by ISSM_NOTIFICATIONS_ENABLED (default OFF)
  ├── Checks user preferences & mandatory operational policy
  ├── Sanitizes copy (strips PII/secrets)
  └── Idempotent DB persist (`notification_events` + `notifications` via `dedupe_key`)
  │
  ├──▶ Private Realtime Broadcast (`notifications:<institution_id>:<user_id>`)
  │      └── Minimal payload only (`{ id, eventType, priority, createdAt }`)
  │          Client re-fetches via authenticated `/api/notifications`
  │
  └──▶ Bounded Web Push Outbox (`push_deliveries`, if `ISSM_WEB_PUSH_ENABLED=true`)
         └── Processed by `push-dispatcher.ts` (VAPID ES256 + RFC 8291 aes128gcm)
             Generic lock-screen copy only; 404/410 auto-disables subscription
```

Failed Realtime broadcasts or Web Push deliveries never roll back or invalidate stored in-app notifications.

---

## 2. Files Changed / Added

### Database Migration (QA-ready, NOT applied to Production or shared QA)
- `supabase/migrations/20261121140000_issm_notifications_v1.sql`

### Shared Config, Env & Types
- `src/lib/notifications/v1-config.ts`
- `src/lib/notifications/client-device.ts`
- `src/types/notifications.ts`
- `src/lib/env/public.ts`
- `src/lib/env/server.ts`
- `scripts/check-client-bundle-secrets.mjs`
- `.env.example`

### Server Services & Workers
- `src/server/services/notifications/web-push-crypto.ts` (RFC 8291/8292 native `node:crypto` VAPID + `aes128gcm`)
- `src/server/services/notifications/service.ts`
- `src/server/services/notifications/admissions-events.ts`
- `src/server/services/notifications/push-dispatcher.ts`
- `src/server/services/notifications/v1-inbox.ts`
- `src/server/services/admissions/communications/domain-event-worker.ts`
- `src/server/services/admissions/communications/worker.ts`
- `src/server/services/admissions/lead-intake.ts`
- `src/server/services/admissions/lead-assignment.ts`
- `src/server/services/admissions/interviews.ts`
- `src/server/services/admissions/applications.ts`
- `src/server/services/admissions/admission-confirmations.ts`
- `src/server/auth/actions.ts`

### API Routes
- `src/app/api/notifications/route.ts`
- `src/app/api/notifications/[id]/read/route.ts`
- `src/app/api/notifications/[id]/open/route.ts`
- `src/app/api/notifications/read-all/route.ts`
- `src/app/api/notifications/preferences/route.ts`
- `src/app/api/notifications/push/subscribe/route.ts`
- `src/app/api/notifications/push/devices/route.ts`
- `src/app/api/notifications/push/logout-revoke/route.ts`
- `src/app/api/internal/push-delivery-worker/route.ts`

### UI, Shell, Logout & PWA Service Worker
- `public/sw.js`
- `src/components/layout/sign-out-button.tsx`
- `src/components/layout/admissions-chrome.tsx`
- `src/app/(protected)/admissions/layout.tsx`
- `src/lib/navigation/admissions-chrome.ts`
- `src/components/notifications/admissions-notification-provider.tsx`
- `src/components/notifications/admissions-notification-bell.tsx`
- `src/components/notifications/admissions-notifications-history.tsx`
- `src/components/notifications/admissions-notification-settings.tsx`
- `src/app/(protected)/admissions/notifications/page.tsx`
- `src/app/(protected)/admissions/settings/notifications/page.tsx`

### Automated Tests
- `tests/unit/notifications-v1.migration-security.test.ts`
- `tests/unit/notifications-v1.webpush-and-sw.test.ts`
- `tests/unit/notifications-v1.service-and-security.test.ts`
- `tests/unit/notifications-v1.events-and-dispatcher.test.ts`
- `tests/unit/notifications-v1.performance-baseline.test.ts`

---

## 3. Database Migrations & RLS Policies
- **`notification_events` & `notifications`**: Safely extends existing tables with Admissions/Operations `event_key`s, `event_type`, `category`, `priority`, `target_type`, `target_id`, `dedupe_key`, `expires_at`, pagination & unread partial indexes (`notifications_user_inst_unread_idx`, `notifications_user_inst_created_idx`), and `notifications_inst_user_dedupe_uidx`. Updates `notifications_protect_immutable_columns()` trigger so authenticated updates can only change `read_at`. Tightens RLS to require `user_id = auth.uid()`, `institution_id = public.current_app_user_institution_id()`, and `public.current_app_user_is_active()`.
- **`push_subscriptions`**: Per-user, per-device subscription store with `unique (user_id, device_id)` and `unique (endpoint_hash)`. Sensitive columns (`endpoint`, `p256dh`, `auth_secret`) are excluded from `authenticated` `SELECT` column grants. RLS restricts `SELECT` / `DELETE` to own active user + institution.
- **`notification_preferences`**: Per-user, per-category preferences (`in_app_enabled`, `push_enabled`, `non_critical_enabled`) with own-user institution-scoped RLS.
- **`push_deliveries`**: Service-role-only queue (`revoke all from public, anon, authenticated`) with `claim_push_deliveries(p_limit)` using `FOR UPDATE SKIP LOCKED`.
- **`realtime.messages`**: Private Broadcast RLS restricting `SELECT` to `realtime.topic() = 'notifications:' || current_app_user_institution_id() || ':' || auth.uid()` and active user check.
- **Retention cleanup**: `purge_expired_notifications()` (`service_role` only) cleans expired notifications and disabled push subscriptions > 90 days.

---

## 4. Event Mappings (Admissions & Operations)
- `NEW_LEAD_RECEIVED` ← `LEAD_CREATED` → Admissions Managers / Admins (coalesced hourly for bulk imports)
- `LEAD_ASSIGNED` ← `LEAD_ASSIGNED` → Assigned Counsellor
- `LEAD_REASSIGNED` ← `LEAD_REASSIGNED` → Newly Assigned Counsellor
- `FOLLOWUP_DUE` / `FOLLOWUP_OVERDUE` ← `processFollowupNotificationSweep` (IST-aware) → Responsible Counsellor (fallback: Admissions Manager)
- `APPLICATION_SUBMITTED` ← `APPLICATION_SUBMITTED` → Linked Counsellor + Reviewers / Managers
- `APPLICATION_STATUS_CHANGED` ← `ELIGIBILITY_DECIDED`, `SELECTION_*` → Linked Counsellor + Reviewers / Managers
- `INTERVIEW_SCHEDULED` / `INTERVIEW_RESCHEDULED` ← `INTERVIEW_SCHEDULED` / `INTERVIEW_RESCHEDULED` → Assigned Panel Members + Linked Counsellor + Managers
- `ASSESSMENT_PENDING` ← `ASSESSMENT_COMPLETED` (`result = 'PENDING'`) → Reviewers / Managers + Linked Counsellor
- `ADMISSION_STATUS_CHANGED` ← `OFFER_ISSUED`, `OFFER_REISSUED`, `OFFER_ACCEPTED`, `OFFER_DECLINED`, `ADMISSION_CONFIRMED`, `ADMISSION_CANCELLED`, `STUDENT_HANDOVER_NEEDS_REVIEW` → Linked Counsellor + Managers
- `EMAIL_DELIVERY_FAILURE` / `WHATSAPP_DELIVERY_FAILURE` ← terminal job failures in `communications/worker.ts` → Admissions Operations Staff / Managers (hourly cooldown)
- `WEBSITE_INTEGRATION_FAILURE` ← terminal intake failures in `lead-intake.ts` → Admissions Admins (hourly cooldown)
- `SYSTEM_WORKFLOW_FAILURE` ← `STUDENT_HANDOVER_FAILED` / domain-event worker failures → Admissions Admins (hourly cooldown)

---

## 5. PWA & Service Worker Impact
- Existing `issm-pwa-v1` precaching, sensitive URL exclusions (`/api/`, `/auth/`, `supabase`), network-only navigation, `/offline` fallback, and `SKIP_WAITING` update flow remain intact and verified by `tests/unit/pwa-foundation.test.ts`.
- Added `push` listener (suppresses duplicate popup when an ISSM tab is already active & focused; displays generic safe copy when closed/backgrounded) and `notificationclick` listener (sanitizes URL strictly to same-origin relative paths and opens `/api/notifications/[id]/open` which re-checks permissions).
- Explicit Sign Out unsubscribes browser `PushManager`, revokes server-side device push subscription (`disabled_reason = 'LOGOUT'`), tears down Realtime, clears client notification state, and preserves `clearPwaStateAfterSignOut()`.

---

## 6. New Environment Variables (All Default OFF)
- `ISSM_NOTIFICATIONS_ENABLED=false` (server-only)
- `ISSM_WEB_PUSH_ENABLED=false` (server-only)
- `VAPID_PUBLIC_KEY=` (server-only env var; passed only to authenticated shell when Web Push is enabled)
- `VAPID_PRIVATE_KEY=` (server-only; guarded by `check-client-bundle-secrets.mjs`)
- `VAPID_SUBJECT=mailto:notifications@issm.in` (server-only)

---

## 7. Test Evidence & Performance Measurements
- `npm run lint`: 0 errors (1 pre-existing warning in `leads-workspace.tsx`).
- `npm run typecheck`: 0 errors.
- `npm run test:sql-writer-guard`: 19/19 passed.
- Notifications V1 + PWA + Isolation + RLS + Regression unit suites: verified in local Vitest runs (exact counts summarized in final report).
- Concurrency benchmark (1, 5, 20, 50 simulated concurrent dispatches): 0% errors, 0% duplicate notifications, bounded DB operations (7 ops/dispatch), p95 < 5 ms in-memory.

---

## 8. Unresolved Blockers & Shared QA Next Steps
- Shared QA Supabase (`wfjfqrhrvfxhtehipnwv`) migration `20261121140000_issm_notifications_v1.sql` has NOT been applied yet (requires explicit approval).
- Real-device Desktop / Android / iOS Home Screen PWA push delivery and live multi-tab Realtime tests require QA deployment with QA VAPID keys and `ISSM_NOTIFICATIONS_ENABLED=true`, `ISSM_WEB_PUSH_ENABLED=true`.

---

## 9. Rollback Instructions
1. **Immediate Runtime Kill Switch**: Set `ISSM_WEB_PUSH_ENABLED=false` and `ISSM_NOTIFICATIONS_ENABLED=false` in Vercel environment variables and redeploy (immediately disables all event creation, Realtime subscriptions, bell UI, and push dispatch with zero schema changes).
2. **Code Rollback**: Revert PR merge commit on `main`.
3. **Database Rollback (if needed)**: Migration is strictly additive (`push_subscriptions`, `notification_preferences`, `push_deliveries`, nullable columns on `notifications`). Existing Academics notification workflows continue operating cleanly even with the schema in place.

---

## 10. Production Rollout Checklist (DO NOT EXECUTE WITHOUT EXPLICIT AUTHORIZATION)
1. Complete QA Preview sign-off against `wfjfqrhrvfxhtehipnwv` (Desktop Chrome/Edge, Android Chrome/PWA, iOS 16.4+ Home Screen PWA, logout isolation, 50-user load check).
2. Add `20261121140000_issm_notifications_v1.sql` to `scripts/production-migration-allowlist.txt` in a reviewed PR.
3. Apply migration to Production (`ulfpefapjpglqrqbmgxp`) via `apply-one` only with explicit Production approval.
4. Generate Production-only VAPID keypair (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) in Vercel Production secrets (never reuse QA VAPID keys).
5. Enable `ISSM_NOTIFICATIONS_ENABLED=true` first (in-app + Realtime pilot), verify error rate & query latency, then enable `ISSM_WEB_PUSH_ENABLED=true`.

# Production performance optimization implementation

**Branch:** `perf/production-hotspot-package-20261227`  
**Date:** 27 December 2026  
**Production changes:** none. No Production migration, ANALYZE, disk expansion, deploy, or `pg_stat_statements` reset.

## Implemented

1. Notifications: unread badge counts use SECURITY INVOKER `notifications_count_own_unread`, with split `expires_at IS NULL` / `expires_at > now()` fallback. Inbox refresh still returns an accurate unread count. REAL/TEST RLS is unchanged. `/api/notifications` now requires an active session before reads.
2. Command Center: `command_center_list_filtered_leads` returns the compact filtered lead set in 2,000-row keyset pages. Existing JS aggregation is unchanged so identical inputs keep identical metrics. OFFSET paging remains as a fallback until the RPC is applied.
3. Follow-ups: `admissions_count_followup_work_queue_buckets` returns TODAY / OVERDUE / UPCOMING / COMPLETED in one pass. MY stays assignment-scoped. TEAM requires lead-ops manager.
4. Academics: faculty SELECT policies keep the same predicates with InitPlan wrapping. `user_id_data_class_visible(user_id)` stays per row.
5. Application defects: fee discussions no longer select `next_action_notes`. Blank and malformed UUIDs are rejected on desk, campus, and faculty-recipient entry points. Unauthenticated academics notification and dashboard JSON routes fail before table reads.
6. `login_username`: reviewed in `LOGIN_USERNAME_MIGRATION_REVIEW_2026-12-27.md`. Not applied.
7. ANALYZE / autovacuum / disk: prepared in `PRODUCTION_MAINTENANCE_AND_DISK_2026-12-27.md`. Not executed.
8. QA load plan and harness: `QA_LOAD_TEST_PLAN_2026-12-27.md`, `scripts/qa-perf-load-test.mjs`.

## Migrations (not applied to Production)

| Version | Purpose |
|---|---|
| `20261227120000` | Command Center filtered lead RPC |
| `20261227121000` | Follow-up work-queue bucket RPC |
| `20261227122000` | Faculty SELECT InitPlan |
| `20261227123000` | Unread notification count RPC |

These files are intentionally absent from the Production allowlist until apply approval.

## Rollback

See `docs/performance/rollbacks/`. Application fallback paths restore the previous OFFSET and four-count behaviour if the RPCs are absent.

## Local validation (27 Dec 2026)

- `npm run typecheck`: pass
- Changed-file ESLint: pass
- `npm test`: 793 files passed, 17 skipped; 6121 tests passed, 85 skipped
- SQL writer / blocked-migration guards: 20/20 pass
- `node scripts/qa-perf-load-test.mjs --dry-run`: refuses Production hosts
- Live QA/Production integration tests: skipped in this environment
- QA migration apply: blocked because the QA env files do not provide a Management API token, and Production-linked `.env.local` is refused for QA writes
- Production migrations, ANALYZE, disk expansion, deploy, and load testing: not executed

## Out of scope until later approval

- Production migration apply
- Production deploy
- `users.login_username` apply-one
- Production ANALYZE
- Disk expansion
- Production load testing
- Lead Desk rewrite
- Statement timeout changes
- Anonymous grants

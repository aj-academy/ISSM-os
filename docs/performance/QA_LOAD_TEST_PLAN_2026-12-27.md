# Isolated QA load-test plan

**QA project:** `wfjfqrhrvfxhtehipnwv`  
**Forbidden targets:** Production `ulfpefapjpglqrqbmgxp`, `https://one.issm.in`  
**Data:** synthetic QA identities and rows only  
**Communications:** disable live email, WhatsApp, and SMS before the run  

This plan is prepared with the optimization branch. Full 100 / 300 / 600 / 1,000 concurrent stages run only after the branch is on QA and live communications are confirmed off.

## Preconditions

1. Apply the three optimization migrations to **QA only**.
2. Seed or reuse synthetic REAL and TEST users: counsellor, admissions admin, single-campus academic admin, dual-campus academic admin.
3. Confirm QA student/faculty tables are populated. Empty Production student tables are not sufficient for Academics acceptance.
4. Set communications flags so the load mix cannot send live messages.
5. Run `node scripts/qa-perf-load-test.mjs --dry-run` and confirm it refuses Production hosts.

## Stages

| Concurrent users | Duration | Mix |
|---|---|---|
| 100 | 10 min | login, dashboard, Lead Desk page, notification inbox, work queue |
| 300 | 10 min | same + Command Center source filter |
| 600 | 10 min | same + campus dashboard |
| 1,000 | 10 min | same; watch pool, timeouts, isolation |

Each stage uses REAL and TEST identities.

## Pass criteria at 1,000 QA users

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

## Equivalence before load

For identical Command Center filters and work-queue scopes, compare old OFFSET / four-count results with the new RPC results on QA. Counts and id sets must match. Counsellor TEAM remains forbidden. TEST users must not see REAL rows.

## Production

Production stays on the existing 1-VU read-only probe until a later deploy approval. Do not load-test Production. Do not reset `pg_stat_statements`.

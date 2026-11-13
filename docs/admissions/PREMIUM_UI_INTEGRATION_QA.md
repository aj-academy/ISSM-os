# Premium UI Integration & Authenticated QA Gate

| Field | Value |
|---|---|
| Branch | `integration/admissions-premium-ui-qa` |
| Base | `origin/main` @ `ed876f03` |
| Worktree | `D:\ISSM ADMISSION\ISSM-os-premium-integration-qa` |

## Merge order (executed)

1. #302 `c4d15277` — clean
2. #303 `d821b83a` — auto-merged `globals.css`
3. #304 `8e7b6a0a` — auto-merged `globals.css`
4. #306 `dafc3c96` — clean
5. #307 `eb5ac4fa` — clean
6. #308 `97356de7` — clean
7. #309 `5a2e4aa7` — clean

No nontrivial content conflicts required manual resolution. Git auto-merged CSS across Wave 0 + design-system + navigation.

## Integration cutover fixes (this branch)

- Desktop: `AdmissionsSidebar` embedded in `IssmAppShell` for Admissions.
- Mobile: shell hamburger/drawer suppressed under `.issm-adm-frame-with-mobile-nav` so only bottom nav + More drawer remain.
- Lead Profile sticky contact sheet uses `.issm-adm-lead-sticky-actions` above bottom nav; Log Call moved to More menu on mobile to protect touch targets.

## Authenticated QA

Requires non-production credentials and a running DEV/QA app. Marked BLOCKED until executed with approved identities.

# ISSM Admissions — Premium Navigation & Application Shell (Prompt 03)

| Field | Value |
|---|---|
| Status | PARTIAL — components + soft mobile integration shipped; desktop shell cutover blocked on PR #302 |
| Base | PR #303 head (`feature/admissions-premium-design-system`) |
| Dependency | PR #302 open (Wave 0 topbar/shell); PR #303 open (design tokens) |
| Authoritative links | `getAdmissionsNavLinks` / `resolveSidebarLinks` |
| Components | `src/components/admissions/nav/*` |
| Model | `src/lib/navigation/admissions-nav-model.ts` |

---

## Dependency strategy

Both #302 and #303 remain open. This work is **stacked on #303** as a draft PR.

| Area | Approach |
|---|---|
| `issm-app-shell.tsx` | **Not edited** (Wave 0 ownership) |
| Wave 0 topbar CSS | **Not rewritten** |
| Design tokens (#303) | Reused |
| Desktop sidebar | New `AdmissionsSidebar` for showcase; production still uses `IssmSidebarNav` |
| Mobile bottom nav | Soft-wired via `AdmissionsAppFrame` |
| Institution switcher | Display-only context; no session/RLS changes |

---

## Navigation inventory (authoritative)

Groups from live links: Overview, CRM, Admissions Process, Operations, Management (+ My Reviews / Reviews for panel/reviewer).

Bottom shortcuts (when authorized): dashboard → leads → work → applications → More.

Unauthorized shortcuts are omitted (example: panel users without Leads never see a dead Lead Desk item).

---

## Institution / campus

Admissions staff are institution-scoped. Campus **selector** remains GSA/`CampusSelector` only. Prompt 03 adds `AdmissionsInstitutionContext` for truncation-safe display — no client-supplied institution IDs.

---

## Search

`AdmissionsNavigationSearchTrigger` is UI structure only. Existing `AdmissionsTopbarSearch` routing in the shell remains the live search until Wave 0 merges and a cutover is planned.

---

## Accessibility

- `aria-current="page"` on active items
- Escape closes More drawer; focus restore
- Touch targets ≥ 44px on bottom nav / icon triggers
- Safe-area padding on bottom nav
- Reduced-motion already covered by Prompt 02 globals

---

## Follow-up after #302 merge

1. Rebase onto main with Wave 0 + #303.
2. Optionally replace desktop `IssmSidebarNav` with `AdmissionsSidebar` inside Admissions shell.
3. Align compact mobile search with Wave 0 topbar search toggle.
4. Authenticated viewport matrix screenshots.

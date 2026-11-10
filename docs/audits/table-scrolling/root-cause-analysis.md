# Root-cause analysis — application-wide table overflow (PR #314 regression)

**Worktree:** `E:\ISSM-global-table-scroll-fix`  
**Base:** `origin/main` @ `0b0225d` (includes PR #314)  
**Reported page:** Production `/super-admin/users`

## Symptoms

1. Application-wide horizontal scrollbar at the bottom of the viewport.
2. Second horizontal scrollbar inside the Users DataTable.
3. Multiple vertical scrolling regions (page content + table wrap).
4. Columns extending beyond the initially visible table area (expected for wide tables; defective when it also expands the page).

## Measured / architectural findings

### Page-level horizontal overflow

**Root cause:** CSS Grid main column used bare `1fr` (`auto` minimum), so descendants with large `min-width` (IssmDataTable table `min-width: 920px`, other wraps `640px+`) expanded the shell past the viewport.

Affected shells before fix:

| Selector | Before | After |
|----------|--------|-------|
| `.issm-shell` | `258px 1fr` | `258px minmax(0, 1fr)` + `overflow-x: clip` |
| `.issm-shell-academics` | `222px 1fr` | `222px minmax(0, 1fr)` |
| collapsed academics/placements | `72px 1fr` | `72px minmax(0, 1fr)` |
| `.issm-shell-placements` | `222px 1fr` | `222px minmax(0, 1fr)` |
| `.issm-shell-admissions` | already `minmax(0, 1fr)` | unchanged |

Global Super Admin reuses Academics CRM chrome (`issm-shell-academics`), so it did **not** inherit Admissions’ earlier `minmax(0, 1fr)` / `overflow-x: clip` containment from PR #311 follow-ups.

### Missing shrink-through on scroll owners

Before fix:

- `.issm-content` lacked global `min-width: 0` (Admissions-only override existed).
- `.issm-datatable` / `__scroll` lacked `min-width: 0` / width containment.
- `.issm-table-wrap` / `.academic-table-wrap` lacked `min-width: 0; max-width: 100%`.

Without shrink-through, `overflow: auto` on a child does not form a reliable scrollport; the ancestor grows instead → **document** horizontal scroll **and** table scroll.

### Nested vertical scrolling

**Intentional (PR #311):**

- `.issm-content { overflow: auto }` — page chrome / short content.
- Bounded table wraps (`.issm-datatable__scroll`, `.issm-table-wrap`, `.academic-table-wrap`, Admissions sticky wraps) — tall grids.

This is not treated as a defect when page-level **horizontal** overflow is eliminated. Removing bounded table vertical scroll would regress PR #311.

### IssmDataTable vs PR #311

PR #314 introduced `.issm-datatable` with `min-width: 920px` on the table and bounded `__scroll`, matching the Placement/Academic wrap pattern, but without the shell/content shrink rules Admissions already had. Conflict is **containment architecture**, not sticky-header logic itself.

### Shared vs local

The defect is **shared layout CSS**, not Users-page-only markup. Fixing shell + wrap containment remediates IssmDataTable and reduces the same class of failure for Placement / Academic / Super Admin `overflow-x-auto` lists.

## Non-fixes (rejected)

- Global `body { overflow-x: hidden }` as the sole remedy (conceals rather than contains).
- Removing table `min-width` (would crush columns instead of scrolling inside the wrap).
- Users-page-only wrapper hack (fails owner’s application-wide requirement).

## Fix summary

1. Shell tracks → `minmax(0, 1fr)` + shell `overflow-x: clip`.
2. `.issm-main` / `.issm-content` → `min-width: 0` (+ max-width).
3. Shared table wraps + IssmDataTable → `min-width: 0` / max-width; datatable `overflow: hidden` with scroll on `__scroll`.

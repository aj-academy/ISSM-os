# Scroll ownership matrix

## Standard (post-fix)

| Surface | Horizontal owner | Vertical owner | Notes |
|---------|------------------|----------------|-------|
| Document (`html`/`body`) | **None** at normal widths | None (module shells manage) | Do not use body `overflow-x: hidden` as sole fix |
| `.issm-shell` (+ module variants) | Clipped (`overflow-x: clip` on base shell) | N/A | Main track `minmax(0, 1fr)` |
| Sidebar `.issm-sidebar` | Hidden | Inner `.min-h-0` nav region | PR #311 |
| `.issm-content` | Contained (`min-width: 0`) | Page chrome / short lists | May scroll when table unbounded |
| IssmDataTable `__scroll` | Table H scroll | Bounded table V scroll | Sticky thead inside `__scroll` |
| `.issm-table-wrap` / PlacementTable | Wrap | Bounded wrap (`--unbounded` opt-out) | Sticky `th` |
| `.academic-table-wrap` | Wrap | Bounded wrap | Sticky `th` |
| AdmissionsDataTable | Wrap (+ `contain: inline-size` ≤1024) | Bounded when sticky | Cards on small screens |
| `.issm-table-scroll` | Helper H only | Page | Marks / mappings |
| Super Admin Pattern F | Local `overflow-x-auto` | Page `.issm-content` | Sticky optional |

## Duplicate ownership rules

1. **Never** let table `min-width` expand the document — shell + content must shrink.
2. Prefer **one** H scrollport per table (the wrap / `__scroll`), not document + wrap.
3. Bounded V scroll + page V scroll is allowed when chrome sits outside the table wrap (PR #311).
4. Opt out of bounded V with `.issm-table-wrap--unbounded` for short/embedded tables.
5. Modals / dialogs must remain outside clipped scroll owners (portal / top-layer); shell `overflow-x: clip` must not trap focus UI.

## Desktop / tablet / mobile

| Breakpoint | Expectation |
|------------|-------------|
| ≥1280 | No document H overflow; wide tables scroll in wrap; sticky headers in wrap |
| 768–1279 | Same; Admissions may use `contain: inline-size` |
| ≤767 | IssmDataTable drops max-height (page V may own tall lists); wrap H scroll still required; no document H overflow |

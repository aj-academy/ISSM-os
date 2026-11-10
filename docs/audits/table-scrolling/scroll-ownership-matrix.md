# Scroll ownership matrix

## Standard (post-fix)

| Surface | Horizontal owner | Vertical owner | Notes |
|---------|------------------|----------------|-------|
| Document (`html`/`body`) | **None** | **None** (shell is viewport-locked) | Do not use body `overflow-x: hidden` as sole fix |
| `.issm-shell` (+ module variants) | Clipped (`overflow-x: clip`) | Hidden (`height/max-height: 100dvh`) | Main track `minmax(0, 1fr)` |
| Sidebar `.issm-sidebar` | Hidden | Inner `.min-h-0` nav region | PR #311 |
| `.issm-content` | Contained (`min-width: 0`) | Page scroll owner for non-table pages | `overflow: auto` inside locked shell |
| `html`/`body:has(.issm-shell)` | Hidden | Hidden | Document is never the scroll owner under app chrome |
| `.issm-page-stack` (GSA page chrome) | Contained | Flex host for nested workspace | Required because Users nests workspace under SectionHeader stack |
| `.issm-table-workspace` + IssmDataTable | Table `__scroll` only | Table `__scroll` only (desktop/tablet) | Filters/toolbar/footer outside `__scroll` |
| IssmDataTable `__scroll` | Table H scroll | Fills remaining workspace height | Sticky thead inside `__scroll` |
| `.issm-table-wrap` / PlacementTable | Wrap | Bounded wrap (`--unbounded` opt-out) | Sticky `th` |
| `.academic-table-wrap` | Wrap | Bounded wrap | Sticky `th` |
| AdmissionsDataTable | Wrap (+ `contain: inline-size` ≤1024) | Bounded when sticky | Cards on small screens |
| `.issm-table-scroll` | Helper H only | Page | Marks / mappings |
| Super Admin Pattern F | Local `overflow-x-auto` | Page `.issm-content` | Sticky optional |

## Duplicate ownership rules

1. **Never** let table `min-width` expand the document — shell + content must shrink.
2. Prefer **one** H scrollport per table (the wrap / `__scroll`), not document + wrap.
3. For `.issm-table-workspace` on desktop/tablet: **one** V scrollport (table `__scroll`); content must not also scroll.
4. Non-table pages may use `.issm-content` as the page V scroll owner inside the locked shell.
5. Opt out of bounded V with `.issm-table-wrap--unbounded` for short/embedded tables.
6. Modals / dialogs must remain outside clipped scroll owners (portal / top-layer); shell `overflow-x: clip` must not trap focus UI.

## Desktop / tablet / mobile

| Breakpoint | Expectation |
|------------|-------------|
| ≥1280 | No document H overflow; wide tables scroll in wrap; sticky headers in wrap |
| 768–1279 | Same; Admissions may use `contain: inline-size` |
| ≤767 | IssmDataTable drops max-height (page V may own tall lists); wrap H scroll still required; no document H overflow |

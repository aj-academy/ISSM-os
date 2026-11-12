# ISSM Admissions — Premium Design System Foundation (Prompt 02)

| Field | Value |
|---|---|
| Status | FOUNDATION SHIPPED — page migrations deferred |
| Base | `origin/main` @ `ed876f03` |
| Dependency | PR #302 (Wave 0 responsive shell) — **OPEN / not merged** |
| Tokens | `src/app/globals.css` + `src/lib/admissions/design-system/*` |
| Primitives | `src/components/admissions/ui/*` |
| Showcase | `/admissions/design-system` (gated) |

---

## 1. Integration with PR #302

PR #302 (`fix/admissions-ui-stability-responsive`) changes shared header/topbar CSS, My Work error states, drawer/modal sticky safe-area classes, and foundation tests.

This Prompt 02 branch:

- Starts from current `origin/main` (does **not** assume #302 is merged).
- Avoids rewriting Wave 0 topbar markup (`issm-topbar-institution`, compact search).
- Adds design tokens and utilities at the **start/end** of `globals.css` and as **new component files**.
- Expectation after merge: rebase/merge #302 first or second; resolve `:root` colour updates vs Wave 0 topbar CSS if both touch `globals.css`.

Wave 0 QA remains a separate merge gate.

---

## 2. Semantic tokens

| Role | Token | Value |
|---|---|---|
| Navy | `--issm-navy` | `#18265B` |
| Action accent | `--issm-brand` | `#D91D52` (CTA / active only) |
| Canvas | `--issm-bg` | `#F6F8FC` |
| Surface | `--issm-surface` | `#FFFFFF` |
| Ink | `--issm-ink` | `#172033` |
| Muted | `--issm-muted` | `#667085` |
| Success | `--issm-green` | `#15805D` |
| Warning text | `--issm-amber` | `#9A6410` (AA on white) |
| Warning border | `--issm-amber-border` | `#C68827` |
| Error | `--issm-danger` | `#C43D4B` |

Contrast pairings are asserted in `tests/unit/admissions.design-system.test.ts`.

Typography uses Inter (`next/font`). Body target: **14px** (`--issm-adm-body`). KPI: `--issm-adm-kpi`.

Spacing remains 4px increments (`--issm-adm-space-1` … `--issm-adm-space-8`).

---

## 3. Reusable primitives (ready for Prompt 03)

| Primitive | File | Notes |
|---|---|---|
| Loading button | `loading-button.tsx` | Spinner + busy state |
| Summary card | `summary-card.tsx` | Lead/student identity |
| Action card | `action-card.tsx` | Queue shortcuts |
| KPI / form grids | `kpi-grid.tsx` | Responsive columns |
| Status kinds | `status-kind.tsx` | Label + tone |
| Breadcrumbs | `breadcrumbs.tsx` | Overflow-safe |
| Filter panel | `filter-panel.tsx` | Prompt 04 foundation only |
| Confirm dialog | `confirm-dialog.tsx` | Destructive/neutral |
| Icon map | `lib/.../icons.tsx` | Lucide catalog |

Existing primitives (`PageHeader`, `SectionCard`, `StatCard`, `Empty/Error/Loading`, `Tabs`, `Modal`, `Drawer`, `Field`, `DataTable`) remain canonical.

---

## 4. Showcase access

Route: `/admissions/design-system`

- Not in sidebar navigation.
- Production: `notFound()` unless `ALLOW_DESIGN_SYSTEM_SHOWCASE=1`.
- Always requires Admissions Admin/Manager (or Super Admin) session.

---

## 5. Responsive behaviour

| Width | KPI grid | Forms | Filter panel |
|---|---|---|---|
| 320–430 | 2 cols | 1 col | Bottom sheet |
| 768 | 3 cols | 2 cols | Anchored panel |
| 1024 | 4 cols | 2 cols | Anchored panel |
| 1440 | 6 cols | 2 cols | Anchored panel |

CSS helpers: `.issm-adm-kpi-grid`, `.issm-adm-form-grid`, `.issm-adm-content-frame`, `.issm-adm-truncate-name`, `.issm-adm-wrap-name`.

---

## 6. Out of scope (later prompts)

- Migrating every Admissions workspace to new cards/grids.
- Changing filter query semantics (Prompt 04).
- WhatsApp send functionality.
- Production deploys / migrations.

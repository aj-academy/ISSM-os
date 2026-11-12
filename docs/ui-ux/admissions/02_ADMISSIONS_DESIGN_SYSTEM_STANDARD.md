# ISSM Admissions — Design System Standard

| Field | Value |
|---|---|
| Purpose | Single premium visual contract for Admissions UI polish |
| Scope | Frontend only |
| Source of truth (tokens) | `src/app/globals.css` `:root` ISSM brand tokens |
| Component home | `src/components/admissions/ui/*` |
| Status | STANDARD DEFINED — Prompt 02 foundation tokens/primitives shipped; page migrations still progressive |
| Prompt 02 companion | `08_PREMIUM_DESIGN_SYSTEM_FOUNDATION.md` |

---

## 1. Principles

1. **One chrome system** — All Admissions pages use Admissions UI primitives for headers, sections, tables, empty/error/loading, badges, drawers, tabs.
2. **Workflow depth stays** — Visual polish never removes Current Stage, Next Action, Blockers, or role gates.
3. **One primary action per screen** — Secondary actions are outline/ghost.
4. **Dense but readable** — CRM tables stay compact; hierarchy comes from typography and weight, not more cards.
5. **College language** — Prefer operator labels from existing status maps; avoid raw enum dumps.
6. **No decorative clutter** — No gratuitous gradients, glow, emoji, or multi-shadow stacks.
7. **Brand-true** — Use ISSM action accent (`--issm-brand` / `#D91D52`) and navy (`--issm-navy` / `#18265B`); reserve accent for primary actions; do not introduce purple SaaS tropes.

---

## 2. Typography

| Role | Size | Weight | Color | Notes |
|---|---|---|---|---|
| Page title | 20–22px (`--issm-adm-title`) | 700 | `--issm-ink` / navy | PageHeader default |
| Section title | 16px (`--issm-adm-section`) | 700 | `--issm-ink` | SectionCard header |
| KPI value | 28px (`--issm-adm-kpi`) | 700 | `--issm-ink` | StatCard |
| Body | 14px (`--issm-adm-body`) | 400–500 | `--issm-ink` | Mobile-readable baseline |
| Table cell | 12–13px | 400–500 | `--issm-ink` | Existing DataTable |
| Table header | 11–12px | 600 | `--issm-muted` | Uppercase optional |
| Meta / hint | 13px (`--issm-adm-meta`) | 400 | `--issm-muted` | |
| Badge | 11–12px | 600 | tone + label | Never colour-only |
| Micro / field label | 12px (`--issm-adm-label`) | 600 | `--issm-muted` | Form labels uppercase OK |

**Font:** Keep current Inter stack for polish phase (consistency). Do not introduce a second display font in Admissions alone without OS-wide brand decision.

**Line height:** Body ~1.4–1.5; table ~1.3.

---

## 3. Spacing Scale

Use a constrained scale (px):

`4 · 8 · 12 · 16 · 24 · 32 · 48`

| Context | Token |
|---|---|
| Inline chip gap | 8 |
| Form field gap | 12 |
| Card padding | 12–16 |
| Section stack | 16–24 |
| Page section stack | 20–24 |
| Page bottom breathing | 24–32 |

Avoid random `gap-3` + `space-y-6` mixtures on the same page without intent. Prefer page shell `space-y-5` (20px) as Admissions default.

---

## 4. Color

### Surfaces

| Token | Use |
|---|---|
| `--issm-bg` | App canvas |
| `--issm-surface` / white | Cards, tables, drawers |
| `--issm-line` | Borders, dividers |
| `--issm-surface-muted` | Filter bar / inset |

### Text

| Token | Use |
|---|---|
| `--issm-ink` | Primary text |
| `--issm-muted` | Secondary / meta |
| `--issm-navy` | Emphasis / nav |

### Semantic

| Token | Use |
|---|---|
| `--issm-brand` | Primary CTA, current stage |
| `--issm-green` | Success / completed |
| `--issm-amber` | Warning / attention |
| `--issm-danger` | Blockers / destructive |
| `--issm-blue` | Info |

**Avoid:** Too many simultaneous tone borders on one row of KPI cards. Max 1–2 accent tones in a KPI strip.

---

## 5. Surfaces & Cards

### Standard card (`AdmissionsSectionCard` / `AdmissionsMetricCard`)

- Radius: `rounded-lg` (~8–10px) aligned with `--issm-radius`
- Border: `1px --issm-line`
- Shadow: single soft `0 1px 2px rgba(16,24,40,0.04)` (existing)
- Header: bottom border, title + optional description + actions
- Padding: `px-4 py-3` content

### Forbidden in polish phase

- Introducing a third card style
- Heavy multi-layer shadows
- Gradient card backgrounds

### Migration rule

Replace ad-hoc shadcn `Card` **page chrome** with Admissions primitives. Keep shadcn only where deeply nested interactive widgets already depend on it, then migrate incrementally.

---

## 6. Buttons

| Type | Variant | When |
|---|---|---|
| Primary | `default` (brand) | The one next step |
| Secondary | `outline` | Navigate / alternate |
| Tertiary | `ghost` | Dismiss / low emphasis |
| Danger | outline + danger text or dedicated destructive if added | Cancel admission, destructive confirms |
| Icon | `icon` size | Must have `aria-label` |

**Rules**

- Exactly **one** primary button in page header.
- Header shortcuts beyond primary → outline.
- Destructive actions never compete visually with the happy-path primary.

---

## 7. Badges

Use `AdmissionsStatusBadge` only.

| Domain | Tone helper |
|---|---|
| Lead | `toneForLeadStatus` |
| Application | `toneForApplicationStatus` (expand coverage if needed for presentation) |
| Offer | `toneForOfferStatus` |
| Interview | `toneForInterviewStatus` |
| Confirmation | `toneForConfirmationStatus` |
| Handover | `toneForHandoverStatus` |
| Document / Selection | domain labels + appropriate tone |

**Style:** border + soft fill + text (never color-only). Target ~11px semibold.

---

## 8. Tables

`AdmissionsDataTable` standard:

| Element | Spec |
|---|---|
| Header | Sticky top within wrap; muted; no wrap |
| Row height | Compact (`py-2`) |
| Zebra | Keep subtle even-row tint |
| Hover | Light `--issm-bg` emphasize |
| Selected | Soft brand/navy wash when bulk-select |
| Actions | Right-aligned; More menu must not clip (overflow visible / portal) |
| Empty | `AdmissionsEmptyState` inside wrap |
| Min width | Keep horizontal scroll on small laptops; prefer column priority over shrinking text unreadably |

---

## 9. Forms

- Label above control; required marked
- Group related fields in SectionCard, not nested Card-in-Card
- Validation: inline text under field + form-level alert
- Submit = primary; Cancel = outline/ghost
- Long forms: progressive sections (Identity → Programme → Attribution)
- Preserve duplicate-check UX for leads/applicants

---

## 10. Filters

`AdmissionsFilterBar`:

- Compact wrap; controls align to end
- Active filters summarized as removable chips when >2 active
- Always offer **Reset / Clear**
- Persist via URL query (already common) — keep

Queue chip rows (Leads) remain first-class.

---

## 11. Page Header

Ideal structure:

```
[Title]                         [Primary CTA]
[Subtitle / institution · role]
[Status badges · meta]
```

Component: extend `AdmissionsPageHeader` to support stronger title size without breaking dense pages (optional `size="compact"|"default"`).

Breadcrumbs: optional for Application detail (`Applications / APP-…`) — UI-P2.

---

## 12. KPI / Stat Cards

`AdmissionsStatCard`:

- Max **4–6** visible KPIs depending on role
- Clickable when href is a real work queue
- Hint text for ambiguous metrics (already used for Open Tasks / Pending Docs)
- Avoid duplicating the same metric in KPI strip and Needs Attention without purpose

---

## 13. Drawers

`AdmissionsDrawer`:

| Spec | Value |
|---|---|
| Default max width | 36rem |
| Wide | 42rem (Lead desk) |
| Header | Title + description + close |
| Body | Scroll |
| Footer (new standard) | Sticky optional action bar for primary next action |
| A11y | Keep Escape, focus restore, aria-modal |

---

## 14. Modals / Dialogs

- Confirm destructive with clear consequence copy
- Primary confirm rightmost; cancel left/ghost
- Focus trap expected (use existing dialog primitives where present)

---

## 15. Lifecycle / Progress

`AdmissionsLifecycleStepper` + `AdmissionsApplicationProgress`:

- Keep states: COMPLETE / CURRENT / PENDING / BLOCKED / NOT REQUIRED
- Interactive stage → tab remains
- On 1366: ensure fade/scroll hint if overflowing

---

## 16. Tabs

`AdmissionsTabs`:

- Underline active (current pattern OK)
- Badges for counts (docs incomplete, etc.) encouraged
- URL sync for Application workspace remains required

---

## 17. Empty States

Always include:

1. Why empty
2. Whether normal
3. What to do next (action when permitted)

Never ship bare “No data”.

---

## 18. Error States

Extend standard to:

1. Title
2. Human description (no stack traces)
3. **Retry** and/or alternate path (Open full page / Back)

Lead desk failure pattern (Retry / Open full / Dismiss) is the reference.

---

## 19. Loading States

Prefer **skeletons matching layout**:

- Header bar skeleton
- KPI row skeleton
- Table row skeletons

Avoid blank white + single spinner text as the only Admissions loading experience.

`AdmissionsLoadingState` may remain for inline panels; route-level `loading.tsx` should use skeleton composition.

---

## 20. Navigation

Keep role-aware `getAdmissionsNavLinks` groups:

- Overview
- CRM
- Admissions Process
- Operations
- Management

Polish may refine **labels** only with product approval (e.g. shorten “Follow-ups / My Work” carefully). Do not reshuffle IA casually.

Active state: keep left emphasis / filled active already in shell CSS.

---

## 21. Motion

Allowed in polish:

- Drawer slide / overlay fade (subtle)
- Sidebar collapse transition (existing)
- Hover border transitions (existing)

Avoid: bounce, large parallax, confetti.

---

## 22. Accessibility Baseline

- Contrast: ink/muted on white/bg must remain readable
- Status not color-only
- Icon buttons labeled
- Focus rings visible (`ring` token)
- Keyboard: Escape closes drawers; tabs are keyboard operable

---

## 23. Do / Don’t

**Do**

- Use ISSM tokens
- Prefer Admissions UI kit
- Keep operational density
- One primary CTA

**Don’t**

- Redesign workflow
- Add purple theme
- Add new backend for visual needs
- Inflate card count on Dashboard
- Ship skeleton-less route loading after polish phase A

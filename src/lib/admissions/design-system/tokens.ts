/**
 * ISSM Admissions premium design-token catalog (Prompt 02).
 * CSS source of truth remains `src/app/globals.css` `:root`.
 * This module documents semantic names and contrast-checked pairings.
 */

export const ISSM_PREMIUM_PALETTE = {
  navy: "#18265b",
  /** Action accent — reserved for primary CTAs / active emphasis (not decorative fills). */
  accent: "#d91d52",
  accentDark: "#b81745",
  accentSoft: "#fdf0f4",
  canvas: "#f6f8fc",
  surface: "#ffffff",
  surfaceMuted: "#eef1f7",
  ink: "#172033",
  muted: "#667085",
  line: "#e4e8f0",
  success: "#15805d",
  successSoft: "#e8f6f0",
  /** Darker warning text for AA on light surfaces; soft fill uses amberSoft. */
  warning: "#9a6410",
  warningSoft: "#fff6e8",
  warningBorder: "#c68827",
  error: "#c43d4b",
  errorSoft: "#fcecee",
  info: "#2557a7",
  infoSoft: "#eaf1fb",
  focusRing: "rgba(217, 29, 82, 0.28)",
  disabledFg: "#98a2b3",
  disabledBg: "#f2f4f7",
} as const;

export type IssmPremiumPaletteKey = keyof typeof ISSM_PREMIUM_PALETTE;

/** Semantic roles consumed by Admissions UI primitives. */
export const ISSM_SEMANTIC_TOKENS = {
  color: {
    canvas: "var(--issm-bg)",
    surface: "var(--issm-surface)",
    surfaceMuted: "var(--issm-surface-muted)",
    border: "var(--issm-line)",
    ink: "var(--issm-ink)",
    muted: "var(--issm-muted)",
    navy: "var(--issm-navy)",
    action: "var(--issm-brand)",
    actionHover: "var(--issm-brand-dark)",
    actionSoft: "var(--issm-brand-soft)",
    success: "var(--issm-green)",
    warning: "var(--issm-amber)",
    danger: "var(--issm-danger)",
    info: "var(--issm-info)",
    focus: "var(--issm-focus-ring)",
    disabledFg: "var(--issm-disabled-fg)",
    disabledBg: "var(--issm-disabled-bg)",
  },
  typography: {
    pageTitle: "var(--issm-adm-title)",
    pageTitleCompact: "var(--issm-adm-title-compact)",
    section: "var(--issm-adm-section)",
    kpi: "var(--issm-adm-kpi)",
    body: "var(--issm-adm-body)",
    meta: "var(--issm-adm-meta)",
    micro: "var(--issm-adm-micro)",
    label: "var(--issm-adm-label)",
  },
  space: {
    1: "var(--issm-adm-space-1)",
    2: "var(--issm-adm-space-2)",
    3: "var(--issm-adm-space-3)",
    4: "var(--issm-adm-space-4)",
    5: "var(--issm-adm-space-5)",
    6: "var(--issm-adm-space-6)",
    7: "var(--issm-adm-space-7)",
    8: "var(--issm-adm-space-8)",
  },
  radius: {
    control: "var(--issm-radius-control)",
    card: "var(--issm-radius)",
    pill: "var(--issm-radius-pill)",
  },
  shadow: {
    soft: "var(--issm-shadow-soft)",
    elev: "var(--issm-shadow)",
  },
  size: {
    control: "var(--issm-adm-control-h)",
    controlLg: "var(--issm-adm-control-h-lg)",
    touch: "var(--issm-adm-touch)",
    sidebar: "var(--issm-adm-sidebar-w)",
    drawer: "var(--issm-adm-drawer-w)",
    drawerWide: "var(--issm-adm-drawer-w-wide)",
    modalSm: "var(--issm-adm-modal-sm)",
    modalMd: "var(--issm-adm-modal-md)",
    modalLg: "var(--issm-adm-modal-lg)",
    contentMax: "var(--issm-adm-content-max)",
  },
} as const;

/**
 * Documented WCAG pairings for the premium palette (foreground on background).
 * Ratios are asserted in unit tests — keep in sync with globals.css.
 */
export const ISSM_CONTRAST_PAIRS = [
  { name: "ink-on-canvas", fg: ISSM_PREMIUM_PALETTE.ink, bg: ISSM_PREMIUM_PALETTE.canvas, min: 4.5 },
  { name: "ink-on-surface", fg: ISSM_PREMIUM_PALETTE.ink, bg: ISSM_PREMIUM_PALETTE.surface, min: 4.5 },
  { name: "muted-on-surface", fg: ISSM_PREMIUM_PALETTE.muted, bg: ISSM_PREMIUM_PALETTE.surface, min: 4.5 },
  { name: "navy-on-surface", fg: ISSM_PREMIUM_PALETTE.navy, bg: ISSM_PREMIUM_PALETTE.surface, min: 4.5 },
  { name: "white-on-accent", fg: "#ffffff", bg: ISSM_PREMIUM_PALETTE.accent, min: 4.5 },
  { name: "white-on-navy", fg: "#ffffff", bg: ISSM_PREMIUM_PALETTE.navy, min: 4.5 },
  { name: "success-on-surface", fg: ISSM_PREMIUM_PALETTE.success, bg: ISSM_PREMIUM_PALETTE.surface, min: 4.5 },
  { name: "warning-on-surface", fg: ISSM_PREMIUM_PALETTE.warning, bg: ISSM_PREMIUM_PALETTE.surface, min: 4.5 },
  { name: "error-on-surface", fg: ISSM_PREMIUM_PALETTE.error, bg: ISSM_PREMIUM_PALETTE.surface, min: 4.5 },
  { name: "info-on-surface", fg: ISSM_PREMIUM_PALETTE.info, bg: ISSM_PREMIUM_PALETTE.surface, min: 4.5 },
] as const;

export const ISSM_BREAKPOINTS = {
  xs: 320,
  phone: 375,
  phoneLg: 390,
  phoneXl: 430,
  tablet: 768,
  laptop: 1024,
  desktop: 1440,
} as const;

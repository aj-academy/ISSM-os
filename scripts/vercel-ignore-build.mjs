/**
 * Selective Vercel Ignored Build Step.
 *
 * Exit 0 = skip deployment; exit 1 = build.
 *
 * Policy: keep production `main` builds, allow the Option A Production hold
 * ref (`release/production-hold`) so live Production can stay pinned while
 * `main` continues to receive merges, and allow preview builds only for the
 * active Admissions UI reconstruction branch (and its PR commits), the
 * Mobile + PWA integration branch, the Next.js security hotfix branch, and
 * the application-wide auth email reliability branch (PR #334) while
 * VERCEL_ENV is preview. All other branches remain ignored so we do not
 * broadly re-enable every feature preview.
 *
 * Option A activation still requires an owner-approved Vercel dashboard
 * change: Production Branch → `release/production-hold` (see
 * docs/admissions/PREMIUM_UI_GATE8_OPTION_A_IMPLEMENTATION_PLAN.md).
 *
 * See docs/VERCEL_ENVIRONMENTS.md (previews historically disabled).
 */
const ref = process.env.VERCEL_GIT_COMMIT_REF || "";
const vercelEnv = process.env.VERCEL_ENV || "";

const approvedBranch =
  ref === "main" ||
  ref === "release/production-hold" ||
  ref === "feature/issm-institutional-branding" ||
  ref === "cursor/admissions-ui-ux-reconstruction-4ffe" ||
  ref.startsWith("cursor/admissions-ui-ux-reconstruction-");

const integrationPreview =
  vercelEnv === "preview" &&
  (ref === "integration/pre-handover-mobile-pwa" ||
    ref === "integration/admissions-premium-ui-qa");

const securityPreview =
  vercelEnv === "preview" && ref === "fix/nextjs-security-oct2026";

/** Temporary: PR #334 Auth email QA Preview only — do not broaden. */
const authEmailReliabilityPreview =
  vercelEnv === "preview" &&
  ref === "fix/application-wide-auth-email-reliability";

/** Temporary: PR #339 navigation/filter performance QA Preview only — do not broaden. */
const navigationFiltersPerfPreview =
  vercelEnv === "preview" &&
  ref === "perf/issm-navigation-filters-20261113";

/**
 * Temporary: Phase 4 performance integration rehearsal Preview only.
 * Stack tip (#345) and phase2 heads stay ignored; this branch is main + full stack.
 */
const performanceIntegrationPreview =
  vercelEnv === "preview" &&
  ref === "perf/issm-performance-integration-phase4-20261113";

process.exit(
  approvedBranch ||
    integrationPreview ||
    securityPreview ||
    authEmailReliabilityPreview ||
    navigationFiltersPerfPreview ||
    performanceIntegrationPreview
    ? 1
    : 0,
);

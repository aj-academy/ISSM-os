/**
 * Selective Vercel Ignored Build Step.
 *
 * Exit 0 = skip deployment; exit 1 = build.
 *
 * Policy: keep production `main` builds, and allow preview builds only for the
 * active Admissions UI reconstruction branch (and its PR commits), the
 * Mobile + PWA integration branch, and the Next.js security hotfix branch
 * while VERCEL_ENV is preview. All other branches remain ignored so we do
 * not broadly re-enable every feature preview.
 *
 * See docs/VERCEL_ENVIRONMENTS.md (previews historically disabled).
 */
const ref = process.env.VERCEL_GIT_COMMIT_REF || "";
const vercelEnv = process.env.VERCEL_ENV || "";

const approvedBranch =
  ref === "main" ||
  ref === "feature/issm-institutional-branding" ||
  ref === "cursor/admissions-ui-ux-reconstruction-4ffe" ||
  ref.startsWith("cursor/admissions-ui-ux-reconstruction-");

const integrationPreview =
  vercelEnv === "preview" && ref === "integration/pre-handover-mobile-pwa";

const securityPreview =
  vercelEnv === "preview" && ref === "fix/nextjs-security-oct2026";

/** QA-only Admissions performance recovery stack (#332 → #335). Preview only. */
const admissionsPerfPreview =
  vercelEnv === "preview" &&
  (ref === "fix/admissions-p0-stabilization-20261112" ||
    ref === "fix/admissions-performance-phase2-20261112");

process.exit(
  approvedBranch || integrationPreview || securityPreview || admissionsPerfPreview
    ? 1
    : 0,
);

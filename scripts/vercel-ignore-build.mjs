/**
 * Selective Vercel Ignored Build Step.
 *
 * Exit 0 = skip deployment; exit 1 = build.
 *
 * Policy: keep production `main` builds, and allow preview builds only for the
 * active Admissions UI reconstruction branch (and its PR commits), the
 * Mobile + PWA integration branch, the Next.js security hotfix branch, and
 * the application-wide auth email reliability branch (PR #334) while
 * VERCEL_ENV is preview. All other branches remain ignored so we do not
 * broadly re-enable every feature preview.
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

/** Temporary: PR #334 Auth email QA Preview only — do not broaden. */
const authEmailReliabilityPreview =
  vercelEnv === "preview" &&
  ref === "fix/application-wide-auth-email-reliability";

process.exit(
  approvedBranch ||
    integrationPreview ||
    securityPreview ||
    authEmailReliabilityPreview
    ? 1
    : 0,
);

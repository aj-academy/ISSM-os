/**
 * Selective Vercel Ignored Build Step.
 *
 * Exit 0 = skip deployment; exit 1 = build.
 *
 * Policy: keep production `main` builds, and allow preview builds only for the
 * active Admissions UI reconstruction branch (and its PR commits), the
 * Mobile + PWA integration branch, the Next.js security hotfix branch, the
 * email-integration-completion branch, the website-crm-integration-completion
 * branch, and the admissions-communications-integration-qa combined branch
 * while VERCEL_ENV is preview. All other branches remain ignored so we
 * do not broadly re-enable every feature preview.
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

const emailPreview =
  vercelEnv === "preview" && ref === "feature/email-integration-completion";

const websitePreview =
  vercelEnv === "preview" &&
  ref === "feature/website-crm-integration-completion";

const communicationsIntegrationPreview =
  vercelEnv === "preview" &&
  ref === "feature/admissions-communications-integration-qa";

process.exit(
  approvedBranch ||
    integrationPreview ||
    securityPreview ||
    emailPreview ||
    websitePreview ||
    communicationsIntegrationPreview
    ? 1
    : 0,
);

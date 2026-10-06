/**
 * Selective Vercel Ignored Build Step.
 *
 * Exit 0 = skip deployment; exit 1 = build.
 *
 * Policy: keep production `main` builds, and allow preview builds only for the
 * active Admissions UI reconstruction branch (and its PR commits). All other
 * branches remain ignored so we do not broadly re-enable every feature preview.
 *
 * See docs/VERCEL_ENVIRONMENTS.md (previews historically disabled).
 */
const ref = process.env.VERCEL_GIT_COMMIT_REF || "";

const allow =
  ref === "main" ||
  ref === "feature/admissions-five-round-business-journey" ||
  ref === "cursor/admissions-ui-ux-reconstruction-4ffe" ||
  ref.startsWith("cursor/admissions-ui-ux-reconstruction-");

process.exit(allow ? 1 : 0);

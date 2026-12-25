/**
 * Selective Vercel Ignored Build Step.
 *
 * Exit 0 = skip deployment; exit 1 = build.
 *
 * Policy: keep production `main` builds, allow the Option A Production hold
 * ref (`release/production-hold`) so live Production can stay pinned while
 * `main` continues to receive merges, and allow preview builds only for the
 * active Admissions UI reconstruction branch (and its PR commits), the
 * Mobile + PWA integration branch, the Next.js security hotfix branch, the
 * email-integration-completion branch, the website-crm-integration-completion
 * branch, the application-wide auth email reliability branch (PR #334), the
 * WhatsApp Cloud API QA Preview branch, navigation/filter performance (PR #339),
 * the Phase 4 performance integration rehearsal, the session network-logout
 * hotfix, and the counsellor lead isolation branch (PR #342) while VERCEL_ENV
 * is preview. Staff mood check-in ships via main (feature branch Preview stays
 * ignored). All other branches remain ignored so we do not broadly re-enable
 * every feature preview.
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

const whatsappQaPreview =
  vercelEnv === "preview" &&
  ref === "feature/admissions-whatsapp-cloud-api-complete";

const emailPreview =
  vercelEnv === "preview" && ref === "feature/email-integration-completion";

const websitePreview =
  vercelEnv === "preview" &&
  ref === "feature/website-crm-integration-completion";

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

/**
 * Temporary: Production logout root-cause proxy hardening Preview only.
 * Exact ref match — no wildcards. Production remains main/hold only.
 */
const sessionNetworkLogoutHotfixPreview =
  vercelEnv === "preview" &&
  ref === "hotfix/session-network-logout-20261116";

/** Temporary: PR #342 counsellor lead isolation Preview only — do not broaden. */
const counsellorScopePreview =
  vercelEnv === "preview" &&
  ref === "fix/admissions-counselor-scope-reassignment-20261113";

/** Temporary: Admissions RBAC Corrections QA Preview only — do not broaden. */
const rbacCorrectionsPreview =
  vercelEnv === "preview" &&
  ref === "feature/admissions-rbac-corrections";

/** Temporary: institution-wide duplicate detection + assign-permission QA Preview. */
const duplicateDetectionQaPreview =
  vercelEnv === "preview" &&
  (ref === "fix/p0-lead-desk-load-zero-records" ||
    ref === "fix/admissions-duplicate-detection-qa-20261123");

/** Temporary: Nov 23 handover P0 lead-create + panel interview scope Preview only. */
const handoverP0LeadPanelPreview =
  vercelEnv === "preview" && ref === "fix/handover-p0-lead-panel-scope";

/** Temporary: Admissions Lead Desk Performance Optimization QA Preview only — do not broaden. */
const leadDeskPerfPreview =
  vercelEnv === "preview" &&
  ref === "perf/lead-desk-performance-optimization";

/** Temporary: Student Management enhancement QA Preview only — do not broaden. */
const studentManagementPreview =
  vercelEnv === "preview" &&
  ref === "feature/student-management-full-enhancement";

/**
 * Temporary: ISSM Notifications V1 QA Preview only.
 * Exact ref match — no wildcards. Production remains main/hold only.
 */
const notificationsV1Preview =
  vercelEnv === "preview" && ref === "feature/issm-notifications-v1";

/**
 * Temporary: Emergency Performance Release Candidate QA Preview only.
 * Exact ref match — no wildcards. Production remains main/hold only.
 */
const emergencyPerformanceRcPreview =
  vercelEnv === "preview" && ref === "release/emergency-performance-rc";

/** Temporary: lead deletion access/audit/notify QA Preview only — do not broaden. */
const leadDeletionAccessAuditNotifyPreview =
  vercelEnv === "preview" &&
  ref === "feature/admissions-lead-deletion-access-audit-notify";

/**
 * Temporary: P0 CRM activity persistence & performance QA Preview only.
 * Exact ref match — no wildcards. Production remains main/hold only.
 */
const crmActivityPersistenceP0Preview =
  vercelEnv === "preview" &&
  ref === "fix/crm-activity-persistence-performance-p0";

// Allow the stabilization branch to use its dedicated QA Preview environment.
const platformReliabilityPreview =
  vercelEnv === "preview" &&
  ref === "fix/p0-platform-reliability-concurrency-performance";

/** Temporary: PR #411 application ownership / notify QA Preview only — do not broaden. */
const applicationOwnershipNotifyPreview =
  vercelEnv === "preview" &&
  ref === "fix/admissions-application-ownership-notify";

process.exit(
  approvedBranch ||
    integrationPreview ||
    securityPreview ||
    emailPreview ||
    websitePreview ||
    authEmailReliabilityPreview ||
    whatsappQaPreview ||
    navigationFiltersPerfPreview ||
    performanceIntegrationPreview ||
    sessionNetworkLogoutHotfixPreview ||
    counsellorScopePreview ||
    rbacCorrectionsPreview ||
    duplicateDetectionQaPreview ||
handoverP0LeadPanelPreview ||
    leadDeskPerfPreview ||
    studentManagementPreview ||
    notificationsV1Preview ||
    emergencyPerformanceRcPreview ||
    leadDeletionAccessAuditNotifyPreview ||
    crmActivityPersistenceP0Preview ||
    platformReliabilityPreview ||
    applicationOwnershipNotifyPreview
    ? 1
    : 0,
);

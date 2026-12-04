import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SCRIPT = path.join(ROOT, "scripts/vercel-ignore-build.mjs");

function exitCode(env) {
  const result = spawnSync(process.execPath, [SCRIPT], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      VERCEL_ENV: "",
      VERCEL_GIT_COMMIT_REF: "",
      ...env,
    },
  });
  assert.equal(result.error, undefined);
  return result.status;
}

test("integration preview branch is allowed to build", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "integration/pre-handover-mobile-pwa",
    }),
    1,
  );
});

test("production main still builds", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "main",
    }),
    1,
  );
});

test("option A production hold ref builds", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "release/production-hold",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "release/production-hold",
    }),
    1,
  );
});

test("premium UI integration branch builds on preview only", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "integration/admissions-premium-ui-qa",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "integration/admissions-premium-ui-qa",
    }),
    0,
  );
});

test("main still builds when the environment is unset", () => {
  assert.equal(exitCode({ VERCEL_ENV: "", VERCEL_GIT_COMMIT_REF: "main" }), 1);
});

test("unrelated preview branch is skipped", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/unrelated-preview",
    }),
    0,
  );
});

test("approved feature branches still build", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/issm-institutional-branding",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "feature/issm-institutional-branding",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "cursor/admissions-ui-ux-reconstruction-4ffe",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "cursor/admissions-ui-ux-reconstruction-follow-up",
    }),
    1,
  );
});

test("integration branch is skipped outside preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "integration/pre-handover-mobile-pwa",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "",
      VERCEL_GIT_COMMIT_REF: "integration/pre-handover-mobile-pwa",
    }),
    0,
  );
});

test("a near-miss integration ref is skipped on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "integration/pre-handover-mobile-pwa-extra",
    }),
    0,
  );
});

test("an empty ref is skipped", () => {
  assert.equal(exitCode({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "" }), 0);
});

test("security hotfix builds only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "fix/nextjs-security-oct2026",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "fix/nextjs-security-oct2026",
    }),
    0,
  );
});

test("email integration branch builds only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/email-integration-completion",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "development",
      VERCEL_GIT_COMMIT_REF: "feature/email-integration-completion",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "feature/email-integration-completion",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "",
      VERCEL_GIT_COMMIT_REF: "feature/email-integration-completion",
    }),
    0,
  );
});

test("email integration near-miss refs stay skipped on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/email-integration-completion-extra",
    }),
    0,
  );
});

test("website CRM integration branch builds only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/website-crm-integration-completion",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "feature/website-crm-integration-completion",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "development",
      VERCEL_GIT_COMMIT_REF: "feature/website-crm-integration-completion",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "",
      VERCEL_GIT_COMMIT_REF: "feature/website-crm-integration-completion",
    }),
    0,
  );
});

test("website CRM near-miss refs stay skipped on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/website-crm-integration-completion-extra",
    }),
    0,
  );
});

test("auth email reliability preview branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "fix/application-wide-auth-email-reliability",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "fix/application-wide-auth-email-reliability",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "",
      VERCEL_GIT_COMMIT_REF: "fix/application-wide-auth-email-reliability",
    }),
    0,
  );
});

test("near-miss auth email reliability refs stay skipped", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "fix/application-wide-auth-email-reliability-extra",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "fix/application-wide-auth-email",
    }),
    0,
  );
});

test("navigation filters perf preview branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "perf/issm-navigation-filters-20261113",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "perf/issm-navigation-filters-20261113",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "",
      VERCEL_GIT_COMMIT_REF: "perf/issm-navigation-filters-20261113",
    }),
    0,
  );
});

test("near-miss navigation filters perf refs stay skipped", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "perf/issm-navigation-filters-20261113-extra",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "perf/issm-navigation-filters",
    }),
    0,
  );
});

test("performance integration phase4 preview branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "perf/issm-performance-integration-phase4-20261113",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "perf/issm-performance-integration-phase4-20261113",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "",
      VERCEL_GIT_COMMIT_REF: "perf/issm-performance-integration-phase4-20261113",
    }),
    0,
  );
});

test("near-miss performance integration phase4 refs stay skipped", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "perf/issm-performance-integration-phase4-20261113-extra",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "perf/issm-performance-integration-phase4",
    }),
    0,
  );
});

test("session network-logout hotfix preview branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "hotfix/session-network-logout-20261116",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "hotfix/session-network-logout-20261116",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "hotfix/session-network-logout-20261116-extra",
    }),
    0,
  );
});

test("staff mood check-in feature branch Preview is skipped (ship via main)", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/staff-daily-mood-checkin-20261116",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "feature/staff-daily-mood-checkin-20261116",
    }),
    0,
  );
});

test("WhatsApp Cloud API QA Preview branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/admissions-whatsapp-cloud-api-complete",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "feature/admissions-whatsapp-cloud-api-complete",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/admissions-whatsapp-cloud-api-complete-extra",
    }),
    0,
  );
});

test("counsellor scope reassignment preview branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "fix/admissions-counselor-scope-reassignment-20261113",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "fix/admissions-counselor-scope-reassignment-20261113",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "fix/admissions-counselor-scope-reassignment-20261113-extra",
    }),
    0,
  );
});

test("admissions rbac corrections branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/admissions-rbac-corrections",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "feature/admissions-rbac-corrections",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/admissions-rbac-corrections-extra",
    }),
    0,
  );
});

test("handover P0 lead/panel scope preview branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "fix/handover-p0-lead-panel-scope",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "fix/handover-p0-lead-panel-scope",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "fix/handover-p0-lead-panel-scope-extra",
    }),
    0,
  );
});

test("admissions lead desk performance optimization branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "perf/lead-desk-performance-optimization",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "perf/lead-desk-performance-optimization",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "perf/lead-desk-performance-optimization-extra",
    }),
    0,
  );
});

test("student management enhancement branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/student-management-full-enhancement",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "feature/student-management-full-enhancement",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/student-management-full-enhancement-extra",
    }),
    0,
  );
});

test("lead deletion access audit notify branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/admissions-lead-deletion-access-audit-notify",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "feature/admissions-lead-deletion-access-audit-notify",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/admissions-lead-deletion-access-audit-notify-extra",
    }),
    0,
  );
});

test("notifications v1 feature branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/issm-notifications-v1",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "feature/issm-notifications-v1",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feature/issm-notifications-v1-extra",
    }),
    0,
  );
});

test("p0 crm activity persistence branch is allowed only on preview", () => {
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "fix/crm-activity-persistence-performance-p0",
    }),
    1,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "production",
      VERCEL_GIT_COMMIT_REF: "fix/crm-activity-persistence-performance-p0",
    }),
    0,
  );
  assert.equal(
    exitCode({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "fix/crm-activity-persistence-performance-p0-extra",
    }),
    0,
  );
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

describe("Performance Phase 1 — request-scoped auth memoization", () => {
  it("memoizes authenticated actor and client with React cache (not unstable_cache)", () => {
    const requireUser = read("src/server/authz/require-user.ts");
    const authClient = read("src/server/db/authenticated-client.ts");
    const modules = read("src/server/authz/modules.ts");

    expect(requireUser).toMatch(/import\s*\{\s*cache\s*\}\s*from\s*["']react["']/);
    expect(requireUser).toContain("export const requireAuthenticatedUser = cache(");
    expect(requireUser).not.toContain("unstable_cache");
    expect(requireUser).toContain("Promise.all([");

    expect(authClient).toMatch(/import\s*\{\s*cache\s*\}\s*from\s*["']react["']/);
    expect(authClient).toContain("export const createAuthenticatedServerClient = cache(");
    expect(authClient).not.toContain("unstable_cache");
    expect(authClient).not.toMatch(/globalThis|new Map\(/);

    expect(modules).toContain("export const listAuthorizedModules = cache(");
    expect(modules).not.toContain("unstable_cache");
  });

  it("does not introduce persistent or cross-request auth stores", () => {
    const requireUser = read("src/server/authz/require-user.ts");
    expect(requireUser).not.toMatch(/Redis|lru-cache|module\.exports\s*=\s*\{[^}]*cache/i);
    expect(requireUser).not.toMatch(/let\s+cachedSession|var\s+cachedSession/);
  });
});

describe("Performance Phase 1 — query shape regressions", () => {
  it("faculty dashboard parallelizes independent loaders and scopes enrolments", () => {
    const src = read("src/server/services/dashboard/faculty-dashboard.ts");
    expect(src).toContain("Promise.all([");
    expect(src).toContain("loadAcademicOpsSnapshot");
    expect(src).toContain(".or(scopeOrFilter)");
    expect(src).not.toMatch(
      /\.from\("student_academic_enrolments"\)[\s\S]*?\.limit\(1000\);\s*\n\s*if \(studentError\)/,
    );
  });

  it("loads eligible placement drives in one student-safe read instead of per-drive awaits", () => {
    const src = read("src/server/services/placement/registrations.ts");
    const start = src.indexOf("export async function listStudentEligibleOpenDrives");
    const end = src.indexOf("export async function ", start + 1);
    const fn = src.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(fn.match(/await supabase\.rpc\(/g)).toHaveLength(1);
    expect(fn).toContain('rpc("list_own_placement_opportunities")');
    expect(fn).not.toMatch(/\.from\(|\.in\("drive_id"|for\s*\(/);
    expect(fn).not.toMatch(/placement_eligibility_snapshots|placement_eligibility_generations/);

    const sql = read("supabase/migrations/20261002180000_placement_student_entry_blockers.sql");
    const sqlStart = sql.indexOf("function public.list_own_placement_opportunities");
    const sqlEnd = sql.indexOf("function public.respond_to_placement_drive");
    const body = sql.slice(sqlStart, sqlEnd);
    expect(sqlStart).toBeGreaterThanOrEqual(0);
    expect(body).not.toMatch(/\bLOOP\b|\bFOR\s+\w+\s+IN\b|\bEXECUTE\b/);
    expect(body).toContain("placement_eligibility_generations");
    expect(body).toContain("placement_eligibility_snapshots");
    expect(body).toContain("s.eligible = true");
    expect(body).toContain("placement_candidate_inclusions");
    expect(body).toContain("placement_registrations");
  });

  it("work-queue counts use head count queries", () => {
    const followups = read("src/server/services/admissions/lead-followups.ts");
    const crm = read("src/server/services/admissions/crm-tasks.ts");
    const workQueue = read("src/server/services/admissions/work-queue.ts");
    expect(followups).toContain("countFollowupsForWorkQueue");
    expect(followups).toContain("countFollowupWorkQueueBuckets");
    expect(followups).toContain("admissions_count_followup_work_queue_buckets");
    expect(followups).toMatch(/count:\s*["']exact["']/);
    expect(followups).toMatch(/head:\s*true/);
    expect(crm).toContain("countCrmTasksForWorkQueue");
    expect(crm).toMatch(/count:\s*["']exact["']/);
    expect(crm).toMatch(/head:\s*true/);
    expect(workQueue).toContain("countFollowupWorkQueueBuckets");
    expect(workQueue).toContain("countCrmTasksForWorkQueue");
  });

  it("admissions dashboard splits primary KPIs from secondary performance reports", () => {
    const src = read("src/server/services/admissions/reporting/index.ts");
    expect(src).toContain("export async function getDashboardPrimaryAnalytics");
    expect(src).toContain("export async function getDashboardSecondaryAnalytics");
    const secondaryStart = src.indexOf("export async function getDashboardSecondaryAnalytics");
    const secondary = src.slice(secondaryStart, secondaryStart + 4000);
    expect(secondary).not.toContain("getProgrammePerformanceReport(rawFilters)");
    expect(secondary).toContain("getSourcePerformanceReport(rawFilters)");
    expect(secondary).toContain("getCounsellorPerformanceReport(rawFilters)");
    expect(secondary).not.toContain("getBusinessJourneyDashboardAnalytics");
    expect(secondary).not.toContain("loadDashboardSecondaryIntelligence");
    const primaryStart = src.indexOf("export async function getDashboardPrimaryAnalytics");
    const primaryEnd = src.indexOf("export async function getDashboardSecondaryAnalytics");
    const primary = src.slice(primaryStart, primaryEnd > primaryStart ? primaryEnd : primaryStart + 8000);
    expect(primary).not.toContain("getProgrammePerformanceReport(rawFilters)");
    expect(primary).not.toContain("getBusinessJourneyDashboardAnalytics");
    expect(primary).toContain("emptyDeferredBusinessJourney");
    expect(primary).toContain("attentionCountsBlockFirstPaint");
    expect(primary).not.toContain("admission_application_documents");
    expect(src).toContain("export async function getDashboardAttentionCounts");
  });

  it("placement report facts load companies and drives in parallel", () => {
    const src = read("src/server/services/placement/reports.ts");
    expect(src).toMatch(
      /const \[\{ campusId, campusCode \}, companies, drives\] = await Promise\.all\(\[\s*resolvePlacementSelectedCampusContext[\s\S]*loadCompanies\(supabase, institutionId\),\s*loadDrives\(supabase, institutionId, filters\),/,
    );
  });
});

describe("Performance Phase 1 — navigation and loading UX", () => {
  it("replaces full-page location.assign with soft router navigation", () => {
    const shell = read("src/components/layout/issm-app-shell.tsx");
    const interviews = read("src/components/placement/interview-workspace.tsx");
    expect(shell).toContain("useRouter");
    expect(shell).toContain("router.push(href)");
    expect(shell).not.toContain("window.location.assign");
    expect(interviews).toContain("useRouter");
    expect(interviews).toContain("router.push(interviewsHref(next))");
    expect(interviews).not.toContain("window.location.assign");
  });

  it("adds loading boundaries for placements, admissions dashboard, and super-admin", () => {
    expect(read("src/app/(protected)/placements/loading.tsx")).toContain("OpsDashboardSkeleton");
    expect(read("src/app/(protected)/placements/dashboard/loading.tsx")).toContain(
      "OpsDashboardSkeleton",
    );
    expect(read("src/app/(protected)/placements/reports/loading.tsx")).toContain("OpsReportSkeleton");
    const dashboardLoading = read("src/app/(protected)/admissions/dashboard/loading.tsx");
    expect(dashboardLoading).toContain("AdmissionsProgressLoader");
    expect(read("src/components/ux/issm-loader.tsx")).toContain('aria-busy="true"');
    expect(read("src/components/admissions/ui/progress-loader.tsx")).toContain(
      'aria-busy="true"',
    );
    expect(
      read("src/app/(protected)/super-admin/loading.tsx"),
    ).toContain("aria-busy");
    expect(read("src/components/layout/ops-page-skeleton.tsx")).toContain("AcademicsRouteLoading");
    expect(read("src/components/academics/desk/academics-route-loading.tsx")).toContain(
      "AdmissionsProgressLoader",
    );
    expect(read("src/components/layout/ops-page-skeleton.tsx")).not.toContain("issm-adm-skeleton");
  });
});

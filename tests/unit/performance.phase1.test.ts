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
    expect(requireUser).toMatch(/Promise\.all\(\[\s*supabase\.from\("user_roles"\)/);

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
    expect(src).toContain("loadTodaysClassesMetric");
    expect(src).toContain("loadAcademicOpsSnapshot");
    expect(src).toContain(".or(scopeOrFilter)");
    expect(src).not.toMatch(
      /\.from\("student_academic_enrolments"\)[\s\S]*?\.limit\(1000\);\s*\n\s*if \(studentError\)/,
    );
  });

  it("batches eligible placement drive lookups instead of per-drive awaits", () => {
    const src = read("src/server/services/placement/registrations.ts");
    expect(src).toContain("listStudentEligibleOpenDrives");
    expect(src).toContain('.in("drive_id", driveIds)');
    expect(src).toContain("placement_eligibility_snapshots");
    expect(src).toContain("placement_eligibility_generations");
    expect(src).toContain("placement_registrations");
    // No sequential per-drive snapshot await inside for-of remaining
    expect(src).not.toMatch(
      /for \(const drive of (openDrives|registrationWindowDrives)[\s\S]*?await supabase[\s\S]*?placement_eligibility_snapshots/,
    );
  });

  it("work-queue counts use head count queries", () => {
    const followups = read("src/server/services/admissions/lead-followups.ts");
    const crm = read("src/server/services/admissions/crm-tasks.ts");
    const workQueue = read("src/server/services/admissions/work-queue.ts");
    expect(followups).toContain("countFollowupsForWorkQueue");
    expect(followups).toMatch(/count:\s*["']exact["']/);
    expect(followups).toMatch(/head:\s*true/);
    expect(crm).toContain("countCrmTasksForWorkQueue");
    expect(crm).toMatch(/count:\s*["']exact["']/);
    expect(crm).toMatch(/head:\s*true/);
    expect(workQueue).toContain("countFollowupsForWorkQueue");
    expect(workQueue).toContain("countCrmTasksForWorkQueue");
  });

  it("admissions dashboard runs KPI counts and performance reports in one Promise.all", () => {
    const src = read("src/server/services/admissions/reporting/index.ts");
    const fnStart = src.indexOf("export async function getDashboardAnalytics");
    const slice = src.slice(fnStart, fnStart + 12000);
    expect(slice).toContain("getProgrammePerformanceReport(rawFilters)");
    expect(slice).toContain("getSourcePerformanceReport(rawFilters)");
    expect(slice).toContain("getCounsellorPerformanceReport(rawFilters)");
    // sequential wave of reports after counts should be gone
    expect(slice).not.toMatch(
      /\]\);\s*\r?\n\s*const counts: FunnelCounts[\s\S]*?await Promise\.all\(\[\s*\r?\n\s*getProgrammePerformanceReport/,
    );
  });

  it("placement report facts load companies and drives in parallel", () => {
    const src = read("src/server/services/placement/reports.ts");
    expect(src).toMatch(
      /const \[companies, drives\] = await Promise\.all\(\[\s*loadCompanies/,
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
    expect(
      read("src/app/(protected)/placements/loading.tsx"),
    ).toContain("aria-busy");
    expect(
      read("src/app/(protected)/placements/dashboard/loading.tsx"),
    ).toContain("aria-busy");
    expect(
      read("src/app/(protected)/placements/reports/loading.tsx"),
    ).toContain("aria-busy");
    expect(
      read("src/app/(protected)/admissions/dashboard/loading.tsx"),
    ).toContain("aria-busy");
    expect(
      read("src/app/(protected)/super-admin/loading.tsx"),
    ).toContain("aria-busy");
  });
});

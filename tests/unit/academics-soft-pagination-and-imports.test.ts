import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(relPath: string) {
  return readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Academics soft pagination & import safety contracts", () => {
  it("wires soft JSON endpoints with strict role authorization and zero remount navigation", () => {
    const assessmentsApi = read("src/app/api/academics/assessments/page/route.ts");
    expect(assessmentsApi).toContain('requireAcademicRole(["FACULTY"])');
    expect(assessmentsApi).toContain('requireAcademicRole(["FACULTY_COORDINATOR"])');
    expect(assessmentsApi).toContain("loadFacultyAssessmentListPage");
    expect(assessmentsApi).toContain("body.search");
    expect(assessmentsApi).toContain("body.assessmentType");

    const assessmentCenter = read("src/components/academic-assessments/academic-assessment-center-workspace.tsx");
    expect(assessmentCenter).toContain("onSoftApply={softApplyFilters}");
    expect(assessmentCenter).toContain("AbortController");
    expect(assessmentCenter).toContain("deskAuthKey");

    const assessmentReportsApi = read("src/app/api/academics/assessments/reports/page/route.ts");
    expect(assessmentReportsApi).toContain("loadAssessmentReportsPage");
    expect(assessmentReportsApi).toContain("loadFacultyAssessmentReportsPage");
    const assessmentReportsWs = read("src/components/academic-assessments/assessment-reports-workspace.tsx");
    expect(assessmentReportsWs).toContain("/api/academics/assessments/reports/page");
    expect(assessmentReportsWs).toContain("softReplaceUrl");

    const marksReportsApi = read("src/app/api/academics/marks/reports/page/route.ts");
    expect(marksReportsApi).toContain("loadMarksReportsPage");
    const marksReportsWs = read("src/components/academic-marks/marks-reports-workspace.tsx");
    expect(marksReportsWs).toContain("/api/academics/marks/reports/page");
    expect(marksReportsWs).toContain("softReplaceUrl");
    expect(marksReportsWs).toContain("SoftDeskPageCache");

    const importHistoryApi = read("src/app/api/academics/admin/imports/history/page/route.ts");
    expect(importHistoryApi).toContain("listImportJobs");
    expect(importHistoryApi).toContain("assertCanManagePeople");
    const importWs = read("src/components/people/import-workspace.tsx");
    expect(importWs).toContain("/api/academics/admin/imports/history/page");
    const importPanel = read("src/components/people/import-job-panel.tsx");
    expect(importPanel).toContain("clearAllSoftDeskCaches()");
    expect(importPanel).toContain("router.refresh()");
    expect(importPanel).toContain("confirmInFlightRef");

    const peopleWs = read("src/components/people/people-workspace.tsx");
    expect(peopleWs).toContain("hydratedSnapRef");
    expect(peopleWs).toContain("cache.set(initialKey");
    expect(peopleWs).not.toMatch(/if\s*\(\s*filtersChanged\s*\)\s*\{[^}]*pageCacheRef\.current\.clear/);

    const academicWs = read("src/components/academic/academic-workspace.tsx");
    expect(academicWs).toContain("hydratedSnapRef");
    expect(academicWs).toContain("prefetchMasterTab");
    expect(academicWs).toContain("needsDisplayOptionsForTab");
    expect(academicWs).not.toContain("if (filtersChanged) pageCacheRef.current.clear()");

    const subnav = read("src/components/academics/desk/academics-desk-subnav.tsx");
    expect(subnav).toContain("prefetch={false}");
    expect(subnav).toContain("router.prefetch");
    const backLink = read("src/components/academic/academic-back-link.tsx");
    expect(backLink).toContain("prefetch={false}");
    const sidebar = read("src/components/layout/issm-sidebar-nav.tsx");
    expect(sidebar).toContain("prefetch={false}");
    expect(sidebar).toContain("router.prefetch");
  });
});

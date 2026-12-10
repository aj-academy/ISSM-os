import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics dashboard foundation ops", () => {
  it("adds academicOps to all role dashboard DTOs and empty helpers", () => {
    const types = read("src/types/dashboard.ts");
    expect(types).toContain("academicOps: AcademicOpsSummaryDto");
    expect(types).toContain("publishedResults: number | null");

    for (const file of [
      "src/server/services/dashboard/super-admin-dashboard.ts",
      "src/server/services/dashboard/coordinator-dashboard.ts",
      "src/server/services/dashboard/faculty-dashboard.ts",
      "src/server/services/dashboard/student-dashboard.ts",
    ]) {
      const src = read(file);
      expect(src).toContain("academicOps");
      expect(src).toContain("emptyAcademicOpsSnapshot");
    }
  });

  it("wires role dashboards to AcademicOpsPanel with real-route links", () => {
    const admin = read("src/app/(protected)/academics/admin/page.tsx");
    const adminDesk = read("src/components/dashboard/admin-dashboard-desk.tsx");
    expect(admin).toContain("AdminDashboardDesk");
    expect(adminDesk).toContain("AcademicOpsPanel");
    expect(adminDesk).toContain('href="/academics/admin/students"');
    expect(adminDesk).toContain("Active enrolments");

    const coordinator = read("src/app/(protected)/coordinator/page.tsx");
    expect(coordinator).toContain("AcademicOpsPanel");
    expect(coordinator).toContain("/academics/coordinator/marks");

    const faculty = read("src/app/(protected)/faculty/page.tsx");
    expect(faculty).toContain("AcademicOpsPanel");
    expect(faculty).toContain("/academics/faculty/assessments");

    const student = read("src/app/(protected)/student/page.tsx");
    expect(student).toContain("AcademicOpsPanel");
    expect(student).toContain("showPublishedResults");
    expect(student).toContain("showMarksWorkflow={false}");
    expect(student).toContain("/academics/student/results");
    expect(student).not.toMatch(/hardcoded|sample chart|fake activity/i);
  });

  it("loads student published results via marks service and excludes DRAFT from student upcoming", () => {
    const studentDash = read("src/server/services/dashboard/student-dashboard.ts");
    expect(studentDash).toContain("listStudentPublishedResults");
    expect(studentDash).toContain("studentVisibleUpcoming: true");

    const ops = read("src/server/services/dashboard/academic-ops.ts");
    expect(ops).toContain('in("status", ["SCHEDULED", "COMPLETED", "CANCELLED"])');
    expect(ops).not.toMatch(/eq\("status", "DRAFT"\)/);
  });

  it("does not use service role in dashboard ops loader", () => {
    const ops = read("src/server/services/dashboard/academic-ops.ts");
    expect(ops).not.toMatch(/SUPABASE_SECRET_KEY|createServiceRole|service_role/i);
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  hasCompleteClassContext,
  parseAcademicSchedulingStep,
  resolveSchedulingStep,
  schedulingHref,
} from "@/lib/academic-scheduling";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import { coordinatorNavLinks } from "@/components/layout/app-nav-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Unified Academic Scheduling workspace", () => {
  it("exposes one Academic Scheduling nav item for Admin and Coordinator", () => {
    expect(academicsAdminNavLinks.some((link) => link.key === "scheduling")).toBe(true);
    expect(academicsAdminNavLinks.some((link) => link.key === "mappings")).toBe(false);
    expect(academicsAdminNavLinks.some((link) => link.key === "timetable")).toBe(false);
    expect(coordinatorNavLinks.some((link) => link.key === "scheduling")).toBe(true);
    expect(coordinatorNavLinks.some((link) => link.key === "mappings")).toBe(false);
    expect(coordinatorNavLinks.some((link) => link.key === "timetable")).toBe(false);
  });

  it("keeps Faculty My Classes / My Timetable separate", () => {
    const facultyNav = read("src/components/layout/app-nav-links.ts");
    expect(facultyNav).toContain('label: "Classes"');
    expect(facultyNav).toContain('label: "Timetable"');
    expect(facultyNav).toContain("/academics/faculty/classes");
    expect(facultyNav).toContain("/academics/faculty/timetable");
  });

  it("requires complete class context before later steps", () => {
    const incomplete = {
      programmeId: "p",
      academicYearId: "y",
      batchId: "",
      semesterId: "s",
      sectionId: "sec",
    };
    expect(hasCompleteClassContext(incomplete)).toBe(false);
    expect(resolveSchedulingStep("timetable", incomplete)).toBe("class");
    expect(parseAcademicSchedulingStep({ step: "allocate" })).toBe("allocate");
  });

  it("builds scheduling hrefs with preserved class context", () => {
    expect(
      schedulingHref("/academics/admin/scheduling", "allocate", {
        programmeId: "p1",
        academicYearId: "y1",
        batchId: "b1",
        semesterId: "s1",
        sectionId: "sec1",
      }),
    ).toContain("step=allocate");
    expect(
      schedulingHref("/academics/admin/scheduling", "timetable", {
        programmeId: "p1",
        academicYearId: "y1",
        batchId: "b1",
        semesterId: "s1",
        sectionId: "sec1",
      }),
    ).toContain("sectionId=sec1");
  });

  it("redirects legacy mappings and timetable routes into the workspace", () => {
    expect(read("src/app/(protected)/academics/admin/mappings/page.tsx")).toContain(
      "/academics/admin/scheduling",
    );
    expect(read("src/app/(protected)/academics/admin/timetable/page.tsx")).toContain(
      "timetable",
    );
    expect(read("src/app/(protected)/coordinator/mappings/page.tsx")).toContain(
      "/academics/coordinator/scheduling",
    );
    expect(read("src/app/(protected)/coordinator/timetable/page.tsx")).toContain(
      "timetable",
    );
  });

  it("reuses existing assignment and timetable services without new tables", () => {
    const loader = read("src/server/services/academic-scheduling/load-workspace.ts");
    expect(loader).toContain("listTeachingAssignments");
    expect(loader).toContain("listTimetableAssignmentOptions");
    expect(loader).toContain("resolveManagerWeek");
    expect(loader).not.toContain("create table");
    expect(loader).not.toContain("from(\"teaching_assignments\")");
  });

  it("keeps Class Teacher permission gated by academic admin session", () => {
    const loader = read("src/server/services/academic-scheduling/load-workspace.ts");
    const view = read("src/components/academic-scheduling/academic-scheduling-page.tsx");
    expect(loader).toContain("isAcademicAdminSession");
    expect(view).toContain("canManageClassTeacher={canManageClassTeacher}");
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  countAssignedSchedulingSubjects,
  deriveSchedulingProgress,
  hasCompleteClassContext,
  parseAcademicSchedulingStep,
  resolveSchedulingStep,
  schedulingHref,
  batchesForSchedulingYear,
  resolveUniqueBatchForAcademicYear,
  shouldContinueBoundedRead,
  subjectsForSchedulingClass,
} from "@/lib/academic-scheduling";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import { coordinatorNavLinks } from "@/components/layout/app-nav-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Unified Academic Scheduling workspace", () => {
  it("exposes Timetable as the admin calendar surface (scheduling redirects)", () => {
    expect(academicsAdminNavLinks.some((link) => link.key === "timetable")).toBe(true);
    expect(academicsAdminNavLinks.some((link) => link.key === "scheduling")).toBe(false);
    expect(academicsAdminNavLinks.some((link) => link.key === "mappings")).toBe(false);
    expect(coordinatorNavLinks.some((link) => link.key === "timetable")).toBe(true);
    expect(coordinatorNavLinks.some((link) => link.key === "scheduling")).toBe(false);
    expect(coordinatorNavLinks.some((link) => link.key === "mappings")).toBe(false);
  });

  it("keeps Faculty Timetable as the class entry point (Classes nav removed)", () => {
    const facultyNav = read("src/components/layout/app-nav-links.ts");
    expect(facultyNav).toContain('label: "Timetable"');
    expect(facultyNav).toContain("/academics/faculty/timetable");
    expect(facultyNav).not.toContain('label: "Classes"');
    expect(facultyNav).not.toContain("/academics/faculty/classes");
    expect(facultyNav).toContain('label: "My Class Students"');
    expect(facultyNav).toContain('label: "My Mentees"');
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

  it("fills the batch only when one cohort matches the academic year", () => {
    const batches = [
      { id: "b1", programmeId: "p1", academicYearId: "y1" },
      { id: "b2", programmeId: "p1", academicYearId: "y2" },
      { id: "b3", programmeId: "p1", academicYearId: "y2" },
      { id: "b4", programmeId: "p2", academicYearId: "y1" },
    ];
    expect(batchesForSchedulingYear(batches, "p1", "y1")).toEqual([
      { id: "b1", programmeId: "p1", academicYearId: "y1" },
    ]);
    expect(batchesForSchedulingYear(batches, "p1", "y2")).toHaveLength(2);
    expect(batchesForSchedulingYear(batches, "p1", "")).toEqual([]);
    expect(resolveUniqueBatchForAcademicYear(batches, "p1", "y1")).toEqual({
      ok: true,
      batchId: "b1",
      batch: { id: "b1", programmeId: "p1", academicYearId: "y1" },
    });
    expect(resolveUniqueBatchForAcademicYear(batches, "p1", "y2")).toEqual({
      ok: false,
      reason: "ambiguous",
      count: 2,
    });
    expect(resolveUniqueBatchForAcademicYear(batches, "p1", "missing")).toEqual({
      ok: false,
      reason: "missing",
      count: 0,
    });
    const step = read("src/components/academic-scheduling/class-context-step.tsx");
    expect(step).toContain("batchesForSchedulingYear");
    expect(step).toContain("min-w-0");
    expect(step).toContain("data-class-context-grid");
    const studentEdit = read("src/components/academic/student-edit-workspace.tsx");
    expect(studentEdit).toContain("resolveUniqueBatchForAcademicYear");
    expect(studentEdit).toContain('label="Academic Year"');
    expect(studentEdit).not.toContain('label="Academic batch"');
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

  it("redirects legacy mappings to Setup and scheduling to Timetable", () => {
    expect(read("src/app/(protected)/academics/admin/mappings/page.tsx")).toContain("faculty-assignments"); expect(read("src/app/(protected)/academics/admin/mappings/page.tsx")).toContain("/academics/admin/academic"); expect(read("src/app/(protected)/academics/admin/scheduling/page.tsx")).toContain(
      "/academics/admin/timetable",
    );
    expect(read("src/app/(protected)/academics/admin/timetable/page.tsx")).toContain(
      "TimetableManagerWorkspace",
    );
    expect(read("src/app/(protected)/academics/admin/scheduling/page.tsx")).toContain(
      "/academics/admin/timetable",
    );
    expect(read("src/app/(protected)/coordinator/timetable/page.tsx")).toContain(
      "TimetableManagerWorkspace",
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
    const setup = read("src/components/academic/academic-workspace.tsx");
    const grid = read("src/components/academic-scheduling/subject-allocation-grid.tsx");
    expect(loader).toContain("isAcademicAdminSession");
    expect(view).toContain("canManageClassTeacher={canManageClassTeacher}");
    expect(setup).toContain("SectionClassTeacherPanel");
    expect(grid).not.toContain("assignSectionClassTeacherAction");
  });

  it("reuses the selected class in allocation and timetable", () => {
    const view = read("src/components/academic-scheduling/academic-scheduling-page.tsx");
    const manager = read("src/components/timetable/manager-workspace.tsx");
    const grid = read("src/components/academic-scheduling/subject-allocation-grid.tsx");
    expect(view).toContain("lockClassContext");
    expect(view).toContain("classContext={context}");
    expect(manager).toContain("lockClassContext");
    expect(manager).toContain('data-timetable-context={lockClassContext ? "locked" : "standalone"}');
    expect(grid).toContain("createAssignmentAction");
    expect(grid).toContain("EndAssignmentButton");
    expect(grid).not.toContain("endAssignmentAction");
    expect(grid).not.toContain("bulkAssign");
  });

  it("adds faculty without ending other active assignments and continues bounded reads", () => {
    expect(
      shouldContinueBoundedRead({
        page: 1,
        pageCap: 5,
        pageCount: 100,
        pageSize: 100,
        loaded: 100,
        total: 250,
      }).continue,
    ).toBe(true);
    expect(
      shouldContinueBoundedRead({
        page: 5,
        pageCap: 5,
        pageCount: 100,
        pageSize: 100,
        loaded: 500,
        total: 800,
      }),
    ).toEqual({ continue: false, truncated: true });
    expect(
      shouldContinueBoundedRead({
        page: 2,
        pageCap: 5,
        pageCount: 20,
        pageSize: 100,
        loaded: 120,
        total: 120,
      }).truncated,
    ).toBe(false);
    const entries = read("src/server/services/timetable/entries.ts");
    expect(entries).toContain("faculty_assignments!inner");
    expect(entries).toContain("faculty_assignments.section_id");
  });

  it("reports complete, incomplete, and error workflow states", () => {
    const subjects = subjectsForSchedulingClass(
      [
        { id: "sub-1", programmeId: "p", semesterId: "sem" },
        { id: "sub-2", programmeId: "p", semesterId: "other" },
        { id: "sub-3", programmeId: "p", semesterId: null },
      ],
      { programmeId: "p", semesterId: "sem" },
    );
    expect(subjects.map((row) => row.id)).toEqual(["sub-1", "sub-3"]);
    expect(
      countAssignedSchedulingSubjects(
        subjects,
        [
          {
            assignmentType: "SUBJECT",
            status: "ACTIVE",
            subjectId: "sub-1",
            sectionId: "sec",
          },
        ],
        "sec",
      ),
    ).toBe(1);

    const context = {
      programmeId: "p",
      academicYearId: "y",
      batchId: "b",
      semesterId: "sem",
      sectionId: "sec",
    };
    expect(hasCompleteClassContext(context)).toBe(true);
    expect(
      deriveSchedulingProgress({
        contextComplete: true,
        loadError: false,
        subjectCount: 2,
        assignedSubjectCount: 1,
        timetableEntryCount: 0,
      }),
    ).toMatchObject({ allocate: "incomplete", timetable: "incomplete", review: "incomplete" });
    expect(
      deriveSchedulingProgress({
        contextComplete: true,
        loadError: false,
        subjectCount: 2,
        assignedSubjectCount: 2,
        timetableEntryCount: 3,
      }).review,
    ).toBe("complete");
    expect(
      deriveSchedulingProgress({
        contextComplete: true,
        loadError: true,
        subjectCount: 2,
        assignedSubjectCount: 2,
        timetableEntryCount: 3,
      }).allocate,
    ).toBe("error");
  });
});

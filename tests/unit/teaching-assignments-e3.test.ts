import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseMappingQuery } from "@/lib/mapping-query";
import {
  assignmentStatusLabel,
  assignmentTypeLabel,
} from "@/lib/teaching-assignments";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("E3 Teaching Assignments", () => {
  it("keeps Teaching Assignments workspace labels under Academic Scheduling nav", () => {
    const adminLinks = read("src/lib/navigation/academics-admin-links.ts");
    const coordinatorLinks = read("src/components/layout/app-nav-links.ts");
    const workspace = read("src/components/academic-mapping/teaching-assignments-workspace.tsx");
    expect(adminLinks).toContain('label: "Timetable"');
    expect(coordinatorLinks).toContain('label: "Timetable"');
    expect(workspace).toContain("Teaching Assignments");
    expect(workspace).toContain("Subject & faculty allocation");
    expect(adminLinks).not.toContain('label: "Faculty Mapping"');
  });

  it("parses assignment type, academic year, and default page size 25", () => {
    const query = parseMappingQuery({
      assignmentType: "CLASS_TEACHER",
      academicYearId: "11111111-1111-4111-8111-111111111111",
      status: "ACTIVE",
      search: "math",
    });
    expect(query.assignmentType).toBe("CLASS_TEACHER");
    expect(query.academicYearId).toBe("11111111-1111-4111-8111-111111111111");
    expect(query.search).toBe("math");
    expect(query.pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect(query.pageSize).toBe(25);
  });

  it("keeps Subject Faculty and Class Teacher on existing write paths", () => {
    const assignments = read("src/server/services/academic-mapping/assignments.ts");
    const dialog = read("src/components/academic-mapping/mapping-create-dialog.tsx");
    const form = read("src/components/academic-mapping/placement-form.tsx");
    const actions = read("src/server/actions/academic-mapping.ts");
    expect(assignments).toContain("export async function listTeachingAssignments");
    expect(assignments).toContain("createFacultyAssignment");
    expect(assignments).toContain("endFacultyAssignment");
    expect(assignments).toContain("section_class_teacher_assignments");
    expect(read("src/components/academic/section-class-teacher-panel.tsx")).toContain(
      "assignSectionClassTeacherAction",
    );
    expect(actions).toContain("assignSectionClassTeacherAction");
    expect(dialog).toContain("Class Teacher");
    expect(form).toContain("academicYearId");
    expect(actions).toContain("/academics/admin/mappings");
  });

  it("uses shared DataTable UX contracts on the teaching assignments workspace", () => {
    const workspace = read("src/components/academic-mapping/teaching-assignments-workspace.tsx");
    expect(workspace).toContain("DataTableSearch");
    expect(workspace).toContain("DataTablePagination");
    expect(workspace).toContain("TableHeaderFilter");
    expect(workspace).toContain("DataTableShell");
    expect(workspace).toContain("Campus");
    expect(workspace).toContain("Academic Year");
    expect(workspace).toContain('label="Type"');
    expect(workspace).toContain("EndAssignmentButton");
  });

  it("labels assignment types and statuses for the table", () => {
    expect(assignmentTypeLabel("SUBJECT")).toBe("Subject Faculty");
    expect(assignmentTypeLabel("CLASS_TEACHER")).toBe("Class Teacher");
    expect(assignmentStatusLabel("ACTIVE")).toBe("Active");
    expect(assignmentStatusLabel("ENDED")).toBe("Ended");
    expect(assignmentStatusLabel("CLOSED")).toBe("Ended");
  });

  it("does not invent a new assignment table or end-without-replace class-teacher RPC", () => {
    const assignments = read("src/server/services/academic-mapping/assignments.ts");
    expect(assignments).not.toContain("teaching_assignments");
    expect(assignments).not.toContain("end_section_class_teacher");
    const panel = read("src/components/academic/section-class-teacher-panel.tsx");
    expect(panel).toContain("A change closes the current row and inserts a new one.");
    expect(panel).not.toContain("end_section_class_teacher");
  });
});

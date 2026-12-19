import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  buildProgrammeYearCohortLabels,
  decideProgrammeAcademicYearCohortLink,
  sectionsReferencingOtherProgrammeForYear,
} from "@/lib/academic-year-cohort";

describe("programme–academic year cohort linking", () => {
  it("reuses a single active campus cohort and refuses ambiguous actives", () => {
    expect(
      decideProgrammeAcademicYearCohortLink(
        [
          {
            id: "b1",
            status: "ACTIVE",
            programmeId: "p1",
            academicYearId: "y1",
            campusId: "c1",
          },
        ],
        { programmeId: "p1", academicYearId: "y1", campusId: "c1" },
      ),
    ).toEqual({ action: "reuse", batchId: "b1", reason: "already_linked" });

    expect(
      decideProgrammeAcademicYearCohortLink(
        [
          {
            id: "b1",
            status: "ACTIVE",
            programmeId: "p1",
            academicYearId: "y1",
            campusId: "c1",
          },
          {
            id: "b2",
            status: "ACTIVE",
            programmeId: "p1",
            academicYearId: "y1",
            campusId: "c1",
          },
        ],
        { programmeId: "p1", academicYearId: "y1", campusId: "c1" },
      ),
    ).toEqual({ action: "refuse", reason: "ambiguous_active", count: 2 });
  });

  it("reactivates a single archived match and creates when missing", () => {
    expect(
      decideProgrammeAcademicYearCohortLink(
        [
          {
            id: "b-arch",
            status: "ARCHIVED",
            programmeId: "p1",
            academicYearId: "y1",
            campusId: "c1",
          },
        ],
        { programmeId: "p1", academicYearId: "y1", campusId: "c1" },
      ),
    ).toEqual({ action: "reactivate", batchId: "b-arch", reason: "archived_match" });

    expect(
      decideProgrammeAcademicYearCohortLink([], {
        programmeId: "p1",
        academicYearId: "y1",
        campusId: "c1",
      }),
    ).toEqual({ action: "create", reason: "missing" });
  });

  it("detects sections that already reference another programme for the year", () => {
    const sections = sectionsReferencingOtherProgrammeForYear(
      [
        {
          id: "s1",
          name: "A",
          batchId: "b-other",
          batchProgrammeId: "p-other",
          batchAcademicYearId: "y1",
          batchCampusId: "c1",
        },
        {
          id: "s2",
          name: "B",
          batchId: "b-same",
          batchProgrammeId: "p1",
          batchAcademicYearId: "y1",
          batchCampusId: "c1",
        },
      ],
      { academicYearId: "y1", campusId: "c1", programmeId: "p1" },
    );
    expect(sections.map((row) => row.id)).toEqual(["s1"]);
  });

  it("builds stable cohort labels and wires create + link surfaces", () => {
    expect(
      buildProgrammeYearCohortLabels({
        campusCode: "ALU",
        programmeCode: "12345",
        academicYearName: "ACY25",
        academicYearCode: "ACY25",
      }),
    ).toEqual({
      name: "ALU 12345 ACY25",
      code: "ALU-12345-ACY25",
    });

    const write = readFileSync(
      path.resolve(process.cwd(), "src/server/services/academic-masters/write.ts"),
      "utf8",
    );
    const masters = readFileSync(
      path.resolve(process.cwd(), "src/components/academic/master-forms.tsx"),
      "utf8",
    );
    const workspace = readFileSync(
      path.resolve(process.cwd(), "src/components/academic/academic-workspace.tsx"),
      "utf8",
    );
    const studentEdit = readFileSync(
      path.resolve(process.cwd(), "src/components/academic/student-edit-workspace.tsx"),
      "utf8",
    );
    expect(write).toContain("linkProgrammeToAcademicYear");
    expect(write).toContain("academicYearCreateInputSchema");
    expect(masters).toContain("A programme is required");
    expect(workspace).toContain("linkProgrammeAcademicYearAction");
    expect(workspace).toContain("LINK_PROGRAMME");
    expect(studentEdit).toContain("Class Teacher &amp; Mentor Allotment");
    expect(studentEdit).toContain("saveStudentFacultyMentoringAction");
    expect(studentEdit).toContain("loadStudentFacultyMentoringPreviewAction");
  });
});

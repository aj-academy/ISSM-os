import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { emptyQualificationFilter, type ConsolidatedStudent } from "@/lib/placement/student-dataset";
import {
  mergeCandidateStudents,
  qualificationCriteriaSummary,
  selectQualificationCandidates,
} from "@/lib/placement/qualification-pool";

function student(partial: Partial<ConsolidatedStudent> & Pick<ConsolidatedStudent, "studentId" | "name">): ConsolidatedStudent {
  return {
    campus: null,
    year: null,
    specialization: null,
    section: null,
    house: null,
    mentorId: null,
    mentorName: null,
    mentorStatus: null,
    officialEmail: null,
    mobile: null,
    tenthPercentage: null,
    twelfthPercentage: null,
    ugDegree: null,
    ugCollege: null,
    ugCgpa: null,
    ugPercentage: null,
    mbaSemester1: null,
    mbaSemester2: null,
    mbaSemester3: null,
    mbaSemester4: null,
    ...partial,
  };
}

const academic = student({
  studentId: "academic-1",
  name: "Academic Student",
  campus: "ALU",
  year: "First Year",
  specialization: "Finance",
  section: "Alpha",
  tenthPercentage: 70,
  twelfthPercentage: 68,
  ugDegree: "B.Com",
  ugCollege: "City College",
  ugCgpa: 7.2,
  ugPercentage: 72,
  mbaSemester1: 66,
  mbaSemester2: 67,
  mbaSemester3: 68,
  mbaSemester4: 69,
});
const uploaded = student({
  studentId: "upload-1",
  name: "Aarav Krishnan",
  campus: "ALU",
  year: "First Year",
  specialization: "Finance",
  section: "Alpha",
  tenthPercentage: 62,
  twelfthPercentage: 60,
  ugDegree: "B.Com",
  ugCollege: "Chennai Arts and Science College",
  ugCgpa: 6.2,
  ugPercentage: 58,
  mbaSemester1: 55.5,
  mbaSemester2: 57.25,
});
const manual = student({
  studentId: "manual-1",
  name: "Manual Student",
  campus: "MUST",
  year: "Second Year",
  specialization: "HR",
  section: "Beta",
  tenthPercentage: 80,
  twelfthPercentage: 81,
  ugDegree: "BBA",
  ugCollege: "MUST College",
  ugCgpa: 8,
  ugPercentage: 80,
  mbaSemester1: 70,
  mbaSemester2: 71,
  mbaSemester3: 72,
  mbaSemester4: 73,
});
const dataset = [academic, uploaded, manual];

describe("qualification candidate pool", () => {
  const pool = readFileSync(
    path.resolve(process.cwd(), "src/components/placement/qualification-candidate-pool.tsx"),
    "utf8",
  );
  const page = readFileSync(
    path.resolve(process.cwd(), "src/app/(protected)/placements/drives/[driveId]/eligibility/page.tsx"),
    "utf8",
  );

  it("hides criteria until Set Criteria and does not use name", () => {
    expect(page).toContain("QualificationCandidatePool");
    expect(page).toContain("listPlacementStudentDataset");
    expect(pool).toContain("Not configured");
    expect(pool).toContain("Set Criteria");
    expect(pool).toContain("Generate Candidate Pool");
    expect(pool).toContain("Update Candidate Pool");
    expect(pool).toContain("Edit Criteria");
    expect(pool).toContain("No students match these criteria.");
    expect(pool).toContain("Search students...");
    expect(pool).toContain("Manual Selection");
    expect(pool).toContain('title="Select Students"');
    expect(pool).toContain("Add to Candidate Pool");
    expect(pool).toContain("Adding...");
    expect(pool).toContain("students added");
    expect(pool).toContain("Select All Visible");
    expect(pool).toContain("Clear Selection");
    expect(pool).toContain("More Filters");
    expect(pool).toContain("No students match these filters.");
    expect(pool).toContain("Not Set");
    expect(pool).toContain("Turn On");
    expect(pool).toContain("Turn Off");
    expect(pool).toContain("matchesQualificationFilter");
    expect(pool).toContain("IssmDataTable");
    expect(pool).toContain("issm-placements-directory");
    expect(pool).toContain("placement-qualification-pool");
    expect(pool).toContain("placement-qualification-picker");
    expect(pool).not.toContain("<PlacementTable");
    expect(pool).not.toContain("CandidatePicker");
    expect(pool).not.toMatch(/Student \$\{/);
    expect(pool).not.toContain("Programme");
    expect(pool).not.toContain(">Name<");
    expect(pool).not.toContain("student_profiles");
    expect(pool).not.toContain("rule_version");
    const criteria = pool.slice(pool.indexOf("function CriteriaFields"), pool.indexOf("function SelectField"));
    expect(criteria).not.toMatch(/label="Name"/);
  });

  it("treats blank criteria as unrestricted and combines configured criteria", () => {
    expect(selectQualificationCandidates(dataset, emptyQualificationFilter())).toHaveLength(3);
    const alu = selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), campuses: ["ALU"] });
    expect(alu.map((row) => row.studentId)).toEqual(["academic-1", "upload-1"]);
    const must = selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), campuses: ["MUST"] });
    expect(must.map((row) => row.name)).toEqual(["Manual Student"]);
    expect(selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), years: ["First Year"] }).map((row) => row.studentId)).toEqual([
      "academic-1",
      "upload-1",
    ]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), specializations: ["HR"] }).map((row) => row.studentId),
    ).toEqual(["manual-1"]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), sections: ["Beta"] }).map((row) => row.studentId),
    ).toEqual(["manual-1"]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), tenthPercentage: 65 }).map((row) => row.name),
    ).toEqual(["Academic Student", "Manual Student"]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), twelfthPercentage: 80 }).map((row) => row.name),
    ).toEqual(["Manual Student"]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), ugDegree: "BBA" }).map((row) => row.name),
    ).toEqual(["Manual Student"]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), ugCollege: "Chennai" }).map((row) => row.name),
    ).toEqual(["Aarav Krishnan"]);
    expect(selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), ugCgpa: 8 }).map((row) => row.name)).toEqual([
      "Manual Student",
    ]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), ugPercentage: 72 }).map((row) => row.name),
    ).toEqual(["Academic Student", "Manual Student"]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), mbaSemester1: 66 }).map((row) => row.name),
    ).toEqual(["Academic Student", "Manual Student"]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), mbaSemester2: 67 }).map((row) => row.name),
    ).toEqual(["Academic Student", "Manual Student"]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), mbaSemester3: 68 }).map((row) => row.name),
    ).toEqual(["Academic Student", "Manual Student"]);
    expect(
      selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), mbaSemester4: 69 }).map((row) => row.name),
    ).toEqual(["Academic Student", "Manual Student"]);
    const narrow = selectQualificationCandidates(dataset, {
      ...emptyQualificationFilter(),
      campuses: ["ALU"],
      years: ["First Year"],
      specializations: ["Finance"],
      tenthPercentage: 60,
    });
    expect(narrow.map((row) => row.name)).toEqual(["Academic Student", "Aarav Krishnan"]);
    expect(qualificationCriteriaSummary({
      ...emptyQualificationFilter(),
      campuses: ["ALU"],
      years: ["First Year"],
      specializations: ["Finance"],
      tenthPercentage: 60,
    })).toBe("ALU · First Year · Finance · 10th ≥ 60%");
  });

  it("evaluates academic, uploaded, and manual students once", () => {
    const matches = selectQualificationCandidates(dataset, { ...emptyQualificationFilter(), campuses: ["ALU"] });
    expect(matches.some((row) => row.studentId === "academic-1")).toBe(true);
    expect(matches.some((row) => row.studentId === "upload-1")).toBe(true);
    const merged = mergeCandidateStudents(matches, [uploaded, manual]);
    expect(merged.map((row) => row.studentId)).toEqual(["academic-1", "upload-1", "manual-1"]);
  });
});

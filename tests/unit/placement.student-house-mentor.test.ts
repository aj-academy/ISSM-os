import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PLACEMENT_HOUSES,
  PLACEMENT_INITIAL_MENTOR_NAMES,
  emptyQualificationFilter,
  emptyQualificationInput,
  matchesQualificationFilter,
  mergeQualification,
  normalizeQualification,
  placementHouseLabel,
  placementMentorLabel,
  rowFromMapping,
  suggestColumnMapping,
  type ConsolidatedStudent,
} from "@/lib/placement/student-dataset";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function student(partial: Partial<ConsolidatedStudent> & Pick<ConsolidatedStudent, "studentId" | "name">): ConsolidatedStudent {
  return {
    campus: "ALU",
    year: "First Year",
    specialization: "Finance",
    section: "Alpha",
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

describe("placement student house + mentor application", () => {
  it("exposes the exact house list plus Not Assigned as NULL", () => {
    expect([...PLACEMENT_HOUSES]).toEqual([
      "Phoenix",
      "Peregrine",
      "Pegasus",
      "Raptors",
      "Cerberus",
      "Loxodont",
      "Leviathans",
      "Cretanbull",
      "T-rex",
      "Centaurs",
    ]);
    expect(placementHouseLabel(null)).toBe("Not Assigned");
    expect(normalizeQualification({ ...emptyQualificationInput(), name: "A", campus: "ALU", house: "" }).house).toBeNull();
    expect(
      normalizeQualification({ ...emptyQualificationInput(), name: "A", campus: "ALU", house: "Not Assigned" }).house,
    ).toBeNull();
    expect(
      normalizeQualification({ ...emptyQualificationInput(), name: "A", campus: "ALU", house: "Phoenix" }).house,
    ).toBe("Phoenix");
    expect(
      normalizeQualification({ ...emptyQualificationInput(), name: "A", campus: "ALU", house: "Atlantis" }).errors.join(
        " ",
      ),
    ).toContain("House");
  });

  it("maps dataset house/mentor fields and labels inactive mentors for display", () => {
    const service = read("src/server/services/placement/student-dataset.ts");
    expect(service).toContain("house: asHouse(row.house)");
    expect(service).toContain("mentorId");
    expect(service).toContain("mentorName: asText(row.mentorName)");
    expect(service).toContain("mentorStatus");
    expect(placementMentorLabel("Gayathri")).toBe("Gayathri");
    expect(placementMentorLabel(null)).toBe("Not Assigned");
    expect(placementHouseLabel("Phoenix")).toBe("Phoenix");
  });

  it("combines house and mentor filters with campus/year/specialization/section/search and Not Assigned", () => {
    const rows = [
      student({
        studentId: "a",
        name: "Arun Kumar",
        campus: "ALU",
        year: "Second Year",
        specialization: "Finance",
        section: "Alpha",
        house: "Phoenix",
        mentorId: "m1",
        mentorName: "Saravanan",
        mentorStatus: "ACTIVE",
      }),
      student({
        studentId: "b",
        name: "Bala",
        campus: "ALU",
        year: "Second Year",
        specialization: "Finance",
        section: "Alpha",
        house: null,
        mentorId: null,
        mentorName: null,
        mentorStatus: null,
      }),
      student({
        studentId: "c",
        name: "Chitra",
        campus: "MUST",
        house: "Phoenix",
        mentorId: "m1",
        mentorName: "Saravanan",
        mentorStatus: "INACTIVE",
      }),
    ];
    const filter = {
      ...emptyQualificationFilter(),
      name: "Arun",
      campuses: ["ALU" as const],
      years: ["Second Year" as const],
      specializations: ["Finance" as const],
      sections: ["Alpha" as const],
      houses: ["Phoenix" as const],
      mentorIds: ["m1"],
    };
    expect(rows.filter((row) => matchesQualificationFilter(row, filter)).map((row) => row.studentId)).toEqual(["a"]);
    expect(
      rows
        .filter((row) =>
          matchesQualificationFilter(row, {
            ...emptyQualificationFilter(),
            campuses: ["ALU"],
            houseNotAssigned: true,
            mentorNotAssigned: true,
          }),
        )
        .map((row) => row.studentId),
    ).toEqual(["b"]);
  });

  it("merges house/mentor edits without clearing when import columns are absent", () => {
    const current = student({
      studentId: "a",
      name: "Arun",
      house: "Phoenix",
      mentorId: "m1",
      mentorName: "Saravanan",
      mentorStatus: "ACTIVE",
      ugDegree: "B.Com",
    });
    const mapped = rowFromMapping(
      ["Student Name", "Campus", "UG Degree"],
      ["Arun", "ALU", "BBA"],
      suggestColumnMapping(["Student Name", "Campus", "UG Degree"]),
    );
    expect(mapped.house).toBeUndefined();
    expect(mapped.mentor).toBeUndefined();
    expect(mapped.mentorId).toBeUndefined();
    const preserved = mergeQualification(current, normalizeQualification(mapped));
    expect(preserved.house).toBe("Phoenix");
    expect(preserved.mentorId).toBe("m1");
    expect(preserved.ugDegree).toBe("BBA");
    const cleared = mergeQualification(
      current,
      normalizeQualification({ ...emptyQualificationInput(), name: "Arun", campus: "ALU", house: "", mentorId: "" }),
    );
    expect(cleared.house).toBeNull();
    expect(cleared.mentorId).toBeNull();
    expect(cleared.mentorName).toBeNull();
  });

  it("keeps mentor management and bulk assignment on Placement staff paths only", () => {
    const workspace = read("src/components/placement/placement-student-data-workspace.tsx");
    const mentors = read("src/server/services/placement/mentors.ts");
    const service = read("src/server/services/placement/student-dataset.ts");
    const actions = read("src/server/actions/placement.ts");
    expect(workspace).toContain("Manage Mentors");
    expect(workspace).toContain("Export Selected");
    expect(workspace).not.toContain("Assign House");
    expect(workspace).not.toContain("Assign Mentor");
    expect(workspace).toContain("Not Assigned");
    expect(workspace).toContain("House");
    expect(workspace).toContain("Mentor");
    expect(workspace).toContain("Deactivate");
    expect(workspace).toContain("Reactivate");
    expect(workspace).not.toContain("Delete Mentor");
    expect(mentors).toContain("requirePlacementOperator");
    expect(mentors).toContain("ensureInitialPlacementMentors");
    expect(mentors).toContain("PLACEMENT_INITIAL_MENTOR_NAMES");
    expect(mentors).toContain("session.user.institution_id");
    expect(mentors).toContain("already_initialized");
    expect(mentors).toContain("rows.length > 0");
    expect(mentors).not.toContain("createServiceRole");
    expect(mentors).not.toContain("SERVICE_ROLE");
    expect(service).toContain("house: student.house");
    expect(service).toContain("mentor_id: student.mentorId");
    expect(service).toContain("assignPlacementStudentHouse");
    expect(service).toContain("assignPlacementStudentMentor");
    expect(service).toContain("placement_identity_id");
    expect(service).toContain("Mentor is not recognized");
    expect(actions).toContain("listPlacementMentorsAction");
    expect(actions).toContain("initializeInitialPlacementMentorsAction");
    expect(actions).toContain("createPlacementMentorAction");
    expect(actions).toContain("assignPlacementStudentHouseAction");
    expect(actions).toContain("assignPlacementStudentMentorAction");
    expect(actions).not.toMatch(
      /listPlacementMentorsAction[\s\S]{0,200}ensureInitialPlacementMentors/,
    );
    expect(workspace).toContain("Initialize Default Mentors");
    expect([...PLACEMENT_INITIAL_MENTOR_NAMES]).toEqual(["Saravanan", "Gayathri", "Kaushik"]);
  });

  it("preserves existing import templates and treats House/Mentor as optional", () => {
    const headers = [
      "Student Name",
      "Campus",
      "Year of Study",
      "Spl",
      "Class / Section",
      "SSLC %",
      "HSC %",
      "UG Course",
      "UG College",
      "CGPA",
      "UG %",
      "Sem 1",
      "Sem 2",
      "Sem 3",
      "Sem 4",
    ];
    const mapping = suggestColumnMapping(headers);
    expect(mapping.house).toBeUndefined();
    expect(mapping.mentor).toBeUndefined();
    expect(Object.keys(mapping)).toHaveLength(15);
    const fields = rowFromMapping(headers, ["Arun", "ALU", "First Year", "Finance", "Alpha", "80"], mapping);
    expect(fields.house).toBeUndefined();
    expect(fields.mentor).toBeUndefined();
    const withOptional = suggestColumnMapping([...headers, "House", "Mentor"]);
    expect(withOptional.house).toBe("House");
    expect(withOptional.mentor).toBe("Mentor");
    const optionalRow = rowFromMapping(
      [...headers, "House", "Mentor"],
      ["Arun", "ALU", "First Year", "Finance", "Alpha", "80", "70", "B.Com", "ISSM", "8", "75", "60", "61", "", "", "Phoenix", "Unknown Mentor"],
      withOptional,
    );
    expect(optionalRow.house).toBe("Phoenix");
    expect(optionalRow.mentor).toBe("Unknown Mentor");
    expect(optionalRow.mentorId).toBeUndefined();
    const lib = read("src/lib/placement/student-dataset.ts");
    const workspace = read("src/components/placement/placement-student-data-workspace.tsx");
    expect(lib).toContain("optionalImport");
    expect(workspace).toContain("REQUIRED_IMPORT_FIELDS");
  });

  it("does not expose mentor management on student-facing placement pages", () => {
    const myDrives = read("src/app/(protected)/placements/my-drives/page.tsx");
    expect(myDrives).not.toContain("Manage Mentors");
    expect(myDrives).not.toContain("placement_mentors");
    const mentors = read("src/server/services/placement/mentors.ts");
    expect(mentors).toContain('.eq("institution_id", session.user.institution_id)');
    expect(mentors).not.toMatch(/\.delete\(/);
  });

  it("persists house/mentor edit saves by journey identity id, not qualification primary key", () => {
    const service = read("src/server/services/placement/student-dataset.ts");
    const actions = read("src/server/actions/placement.ts");
    const workspace = read("src/components/placement/placement-student-data-workspace.tsx");
    const listRpc = read("supabase/migrations/20261009120000_placement_student_house_mentor.sql");

    // Dataset studentId is placement_student_identities.id (Aarav case).
    expect(listRpc).toContain("'studentId', i.id");
    expect(service).toContain("updateQualificationByStudentKey");
    expect(service).toMatch(/tryUpdate\("placement_identity_id"\)/);
    expect(service).toContain("throw new AppError(\"NOT_FOUND\", \"Student data could not be saved.\")");
    // Regression: must not update placement-owned rows only by qualifications.id.
    expect(service).not.toMatch(
      /\.update\(\{[\s\S]*?house:[\s\S]*?\}\)\s*\.eq\("id",\s*qualificationId\)/,
    );
    expect(service).not.toMatch(/\.eq\("id",\s*qualificationId\)\s*\.eq\("institution_id"/);

    expect(actions).toContain('message: input.intent === "edit" ? "Changes saved" : "Student added"');
    expect(actions).toContain("persisted: true");
    expect(actions).toContain("persisted: false");
    // UI must not treat non-persisted / failed saves as success.
    expect(workspace).toContain("if (!result.persisted)");
    expect(workspace).toContain("setError(result.message)");
    expect(workspace).toMatch(/if \(!result\.ok\)[\s\S]*?setError\(result\.message\)[\s\S]*?if \(!result\.persisted\)[\s\S]*?setError\(result\.message\)/);
  });
});

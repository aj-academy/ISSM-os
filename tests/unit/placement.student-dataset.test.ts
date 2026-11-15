import { readFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import {
  PLACEMENT_HOUSES,
  PLACEMENT_STUDENT_FIELDS,
  emptyQualificationInput,
  matchQualification,
  matchesQualificationFilter,
  mergeQualification,
  normalizeQualification,
  placementCampusLabel,
  qualificationCampusAfterAcademicFetch,
  resolveCampusFromInstitutionShortName,
  suggestColumnMapping,
  placementDisplayValue,
  placementImportDetailLabel,
  placementImportResultMessage,
  placementImportStatusLabel,
  placementPreviewCounts,
  reviewPlacementImportRows,
  rowFromMapping,
  simulatePlacementImport,
  uniqueStudentIds,
  type AcademicIdentity,
  type ConsolidatedStudent,
  type PlacementQualificationInput,
} from "@/lib/placement/student-dataset";
import { parsePlacementSpreadsheet } from "@/lib/placement/student-spreadsheet";

const migration = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20261003120000_placement_student_qualifications.sql"),
  "utf8",
);

function identity(partial: Partial<AcademicIdentity> & Pick<AcademicIdentity, "studentId" | "fullName" | "campus">): AcademicIdentity {
  return {
    registerNumber: partial.registerNumber ?? "",
    officialEmail: partial.officialEmail ?? "",
    ...partial,
  };
}

function input(partial: Partial<PlacementQualificationInput> = {}): PlacementQualificationInput {
  return { ...emptyQualificationInput(), name: "Arun Kumar", campus: "ALU", ...partial };
}

const alu = identity({ studentId: "alu-1", fullName: "Arun Kumar", campus: "ALU", registerNumber: "ALU-1" });
const must = identity({ studentId: "must-1", fullName: "Arun Kumar", campus: "MUST", registerNumber: "MUST-1" });

describe("placement student dataset", () => {
  it("keeps the student fields in the required order", () => {
    expect(PLACEMENT_STUDENT_FIELDS.map((field) => field.label)).toEqual([
      "Name",
      "Campus",
      "Year",
      "Specialization",
      "Section",
      "House",
      "Mentor",
      "10th Percentage",
      "12th Percentage",
      "UG Degree",
      "UG College",
      "UG CGPA",
      "UG Percentage",
      "MBA Semester 1",
      "MBA Semester 2",
      "MBA Semester 3",
      "MBA Semester 4",
    ]);
  });

  it("resolves campus only from institution short name ALU or MUST", () => {
    expect(resolveCampusFromInstitutionShortName("ALU")).toBe("ALU");
    expect(resolveCampusFromInstitutionShortName(" must ")).toBe("MUST");
    expect(resolveCampusFromInstitutionShortName("ISSM")).toBeNull();
    expect(qualificationCampusAfterAcademicFetch(undefined)).toBeNull();
    expect(qualificationCampusAfterAcademicFetch(null)).toBeNull();
    expect(qualificationCampusAfterAcademicFetch("ALU")).toBe("ALU");
    expect(qualificationCampusAfterAcademicFetch("MUST")).toBe("MUST");
    expect(placementCampusLabel(null)).toBe("Not Set");
  });

  it("normalizes campus, year, specialization, and section", () => {
    const row = normalizeQualification(
      input({
        campus: " alu ",
        year: "second year",
        specialization: "finance",
        section: "alpha",
        tenthPercentage: "82",
        ugCgpa: "8.2",
      }),
    );
    expect(row.errors).toEqual([]);
    expect(row.campus).toBe("ALU");
    expect(row.year).toBe("Second Year");
    expect(row.specialization).toBe("Finance");
    expect(row.section).toBe("Alpha");
    expect(normalizeQualification(input({ campus: "City" })).errors.join(" ")).toContain("Campus is not recognized");
    expect(normalizeQualification(input({ year: "Third Year" })).errors.join(" ")).toContain("Year");
    expect(normalizeQualification(input({ specialization: "Design" })).errors.join(" ")).toContain("Specialization");
    expect(normalizeQualification(input({ section: "Omega" })).errors.join(" ")).toContain("Section");
  });

  it("matches an academic student inside the same campus and keeps one identity", () => {
    const excel = matchQualification(input({ tenthPercentage: "82" }), [alu, must]);
    const csv = matchQualification(input({ twelfthPercentage: "79" }), [alu, must]);
    const manual = matchQualification(input({ ugDegree: "B.Com" }), [alu, must]);
    expect(excel.status).toBe("MATCHED");
    expect(csv.studentId).toBe("alu-1");
    expect(manual.studentId).toBe("alu-1");
    expect(uniqueStudentIds([excel.studentId, csv.studentId, manual.studentId, excel.studentId])).toEqual(["alu-1"]);
  });

  it("does not match an ALU upload to a MUST student with the same name", () => {
    const decision = matchQualification(input(), [must]);
    expect(decision.status).toBe("UNMATCHED");
    expect(decision.studentId).toBeNull();
  });

  it("sends an ambiguous campus match to review", () => {
    const other = identity({ studentId: "alu-2", fullName: "Arun Kumar", campus: "ALU" });
    expect(matchQualification(input(), [alu, other]).status).toBe("NEEDS_REVIEW");
  });

  it("leaves an unknown student unmatched and does not invent an identity", () => {
    expect(matchQualification(input({ name: "New Student" }), [alu]).status).toBe("UNMATCHED");
  });

  it("updates qualification data on the same student", () => {
    const current: ConsolidatedStudent = {
      studentId: "alu-1",
      name: "Arun Kumar",
      campus: "ALU",
      year: "Second Year",
      specialization: "Finance",
      section: "Alpha",
      house: null,
      mentorId: null,
      mentorName: null,
      mentorStatus: null,
      officialEmail: null,
      mobile: null,
      tenthPercentage: 82,
      twelfthPercentage: null,
      ugDegree: null,
      ugCollege: null,
      ugCgpa: null,
      ugPercentage: null,
      mbaSemester1: null,
      mbaSemester2: null,
      mbaSemester3: null,
      mbaSemester4: null,
    };
    const merged = mergeQualification(
      current,
      normalizeQualification(input({ ugDegree: "B.Com", ugPercentage: "74" })),
    );
    expect(merged.studentId).toBe("alu-1");
    expect(merged.tenthPercentage).toBe(82);
    expect(merged.ugDegree).toBe("B.Com");
    expect(merged.ugPercentage).toBe(74);
  });

  it("suggests column mappings and reads xlsx and csv as data", () => {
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
    expect(mapping.name).toBe("Student Name");
    expect(mapping.section).toBe("Class / Section");
    expect(mapping.mbaSemester4).toBe("Sem 4");

    const sheet = XLSX.utils.aoa_to_sheet([headers, ["Arun Kumar", "ALU", "Second Year", "Finance", "Alpha", "82"]]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Students");
    const xlsxBytes = XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const parsed = parsePlacementSpreadsheet("students.xlsx", new Uint8Array(xlsxBytes));
    expect(parsed.rows[0]?.[0]).toBe("Arun Kumar");

    const csv = parsePlacementSpreadsheet(
      "students.csv",
      new TextEncoder().encode("Student Name,Campus\nArun Kumar,MUST\n"),
    );
    expect(csv.rows[0]).toEqual(["Arun Kumar", "MUST"]);

    const titled = XLSX.utils.aoa_to_sheet([
      ["ISSM Placement Students"],
      ["Workbook description"],
      ["", ""],
      headers,
      ["Aarav Krishnan", "ALU", "First Year", "Finance", "Alpha", "62", "60", "B.Com", "Chennai Arts and Science College", "6.2", "58", "55.5", "57.25", "", ""],
      ...Array.from({ length: 39 }, (_, index) => [
        `Student ${index + 2}`,
        index % 2 === 0 ? "MUST" : "ALU",
        "Second Year",
        "HR",
        "Beta",
        "70",
      ]),
    ]);
    const titledBook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(titledBook, titled, "Students");
    const titledBytes = XLSX.write(titledBook, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const detected = parsePlacementSpreadsheet("ISSM_Placement_Students.xlsx", new Uint8Array(titledBytes));
    expect(detected.headers[0]).toBe("Student Name");
    expect(detected.rows).toHaveLength(40);
    expect(detected.rows[0]?.[0]).toBe("Aarav Krishnan");
    expect(detected.rows[0]?.[1]).toBe("ALU");
    expect(Object.keys(suggestColumnMapping(detected.headers))).toHaveLength(15);
    expect(placementImportStatusLabel("MATCHED")).toBe("Ready");
    expect(placementImportStatusLabel("UNMATCHED")).toBe("Ready");
    expect(placementImportStatusLabel("NEEDS_REVIEW")).toBe("Needs Review");
    expect(placementImportStatusLabel("INVALID")).toBe("Invalid");
    expect(placementImportDetailLabel("MATCHED")).toBe("Existing Student");
    expect(placementImportDetailLabel("UNMATCHED")).toBe("New Student");
    expect(placementDisplayValue("")).toBe("—");
    expect(placementDisplayValue(null)).toBe("—");
    expect(() =>
      parsePlacementSpreadsheet("bad.csv", new TextEncoder().encode("Name\n=1+1\n")),
    ).toThrow("FORMULA");
    expect(() => parsePlacementSpreadsheet("bad.xlsm", new Uint8Array([1, 2, 3]))).toThrow("UNSUPPORTED");
  });

  it("filters qualification, manual selection, and applicant views without treating a filter as eligibility", () => {
    const students: ConsolidatedStudent[] = [
      {
        studentId: "keep",
        name: "Arun Kumar",
        campus: "ALU",
        year: "Second Year",
        specialization: "Finance",
        section: "Alpha",
        house: "Phoenix",
        mentorId: "m1",
        mentorName: "Saravanan",
        mentorStatus: "ACTIVE",
        officialEmail: null,
        mobile: null,
        tenthPercentage: 82,
        twelfthPercentage: 79,
        ugDegree: "B.Com",
        ugCollege: "ISSM",
        ugCgpa: 8,
        ugPercentage: 74,
        mbaSemester1: 70,
        mbaSemester2: 71,
        mbaSemester3: 72,
        mbaSemester4: 73,
      },
      {
        studentId: "drop",
        name: "Arun Kumar",
        campus: "MUST",
        year: "First Year",
        specialization: "HR",
        section: "Beta",
        house: null,
        mentorId: null,
        mentorName: null,
        mentorStatus: null,
        officialEmail: null,
        mobile: null,
        tenthPercentage: 40,
        twelfthPercentage: 40,
        ugDegree: "BBA",
        ugCollege: "Other",
        ugCgpa: 5,
        ugPercentage: 50,
        mbaSemester1: 40,
        mbaSemester2: 40,
        mbaSemester3: 40,
        mbaSemester4: 40,
      },
    ];
    const filter = {
      name: "Arun",
      campuses: ["ALU" as const],
      campusNotSet: false,
      years: ["Second Year" as const],
      specializations: ["Finance" as const],
      sections: ["Alpha" as const],
      houses: [] as Array<(typeof PLACEMENT_HOUSES)[number]>,
      houseNotAssigned: false,
      mentorIds: [] as string[],
      mentorNotAssigned: false,
      tenthPercentage: 60,
      twelfthPercentage: 60,
      ugDegree: "B.Com",
      ugCollege: "ISSM",
      ugCgpa: 7,
      ugPercentage: 65,
      mbaSemester1: 60,
      mbaSemester2: 60,
      mbaSemester3: 60,
      mbaSemester4: 60,
    };
    expect(students.filter((student) => matchesQualificationFilter(student, filter)).map((student) => student.studentId)).toEqual([
      "keep",
    ]);
    const studentsPanel = readFileSync(
      path.resolve(process.cwd(), "src/components/placement/drive-students-panel.tsx"),
      "utf8",
    );
    expect(studentsPanel).toContain("Applicant filters do not mark a student eligible.");
    expect(studentsPanel).not.toContain("generatePlacementEligibilitySnapshotAction");
  });

  it("keeps qualification storage on the canonical student and inside the institution", () => {
    expect(migration).not.toContain("campus_id");
    expect(migration).not.toContain("insert into public.student_profiles");
    expect(migration).toContain("unique (institution_id, student_id)");
    expect(migration).toContain("references public.student_profiles");
    expect(migration).toContain("public.is_placement_operator()");
    expect(migration).toContain("institution_id = public.current_app_user_institution_id()");
    expect(migration).not.toContain("for all");
    expect(migration).not.toContain("for delete");
    expect(migration).toContain("Does not write academic tables.");
    expect(migration).toContain("on conflict (institution_id, student_id) do nothing");
  });

  it("keeps an assigned campus across a later academic fetch and filters Not Set separately", () => {
    const unset: ConsolidatedStudent = {
      studentId: "new-1",
      name: "Arun Kumar",
      campus: qualificationCampusAfterAcademicFetch(null),
      year: "Second Year",
      specialization: "Finance",
      section: "Alpha",
      house: null,
      mentorId: null,
      mentorName: null,
      mentorStatus: null,
      officialEmail: null,
      mobile: null,
      tenthPercentage: 82,
      twelfthPercentage: 79,
      ugDegree: null,
      ugCollege: null,
      ugCgpa: null,
      ugPercentage: null,
      mbaSemester1: null,
      mbaSemester2: null,
      mbaSemester3: null,
      mbaSemester4: null,
    };
    expect(placementCampusLabel(unset.campus)).toBe("Not Set");
    const assigned = { ...unset, campus: "ALU" as const };
    expect(qualificationCampusAfterAcademicFetch(assigned.campus)).toBe("ALU");
    const withMarks = mergeQualification(
      assigned,
      normalizeQualification(input({ tenthPercentage: "82", twelfthPercentage: "79", ugDegree: "B.Com" })),
    );
    expect(withMarks.studentId).toBe("new-1");
    expect(withMarks.campus).toBe("ALU");
    expect(withMarks.ugDegree).toBe("B.Com");
    const base = { ...emptyFilter(), campuses: ["ALU" as const] };
    expect(matchesQualificationFilter(unset, base)).toBe(false);
    expect(matchesQualificationFilter(assigned, base)).toBe(true);
    expect(matchesQualificationFilter(assigned, { ...emptyFilter(), campuses: ["MUST"] })).toBe(false);
    expect(matchesQualificationFilter(unset, { ...emptyFilter(), campusNotSet: true })).toBe(true);
    expect(matchesQualificationFilter(assigned, { ...emptyFilter(), campusNotSet: true })).toBe(false);
    expect(
      matchesQualificationFilter(assigned, {
        ...emptyFilter(),
        campuses: ["ALU"],
        years: ["Second Year"],
        specializations: ["Finance"],
        sections: ["Alpha"],
      }),
    ).toBe(true);
    const mustTwin = identity({ studentId: "must-2", fullName: "Arun Kumar", campus: "MUST" });
    expect(matchQualification(input({ campus: "ALU" }), [mustTwin]).status).toBe("UNMATCHED");
  });

  it("treats a valid unmatched upload as ready and reuses a confident match", () => {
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
    const aarav = [
      "Aarav Krishnan",
      "ALU",
      "First Year",
      "Finance",
      "Alpha",
      "62",
      "60",
      "B.Com",
      "Chennai Arts and Science College",
      "6.2",
      "58",
      "55.5",
      "57.25",
      "",
      "",
    ];
    const sheet = XLSX.utils.aoa_to_sheet([
      ["ISSM Placement Students"],
      ["Workbook description"],
      ["", ""],
      headers,
      aarav,
      ...Array.from({ length: 39 }, (_, index) => [
        `Student ${index + 2}`,
        index % 2 === 0 ? "MUST" : "ALU",
        "First Year",
        "Finance",
        "Alpha",
        "70",
        "71",
        "B.Com",
        "City College",
        "7.1",
        "70",
        "60",
        "61",
        "",
        "",
      ]),
    ]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Students");
    const parsed = parsePlacementSpreadsheet(
      "ISSM_Placement_UAT_Test_Data_40_Students.xlsx",
      new Uint8Array(XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer),
    );
    expect(parsed.rows).toHaveLength(40);
    expect(parsed.headers[0]).toBe("Student Name");
    const mapping = suggestColumnMapping(parsed.headers);
    expect(Object.keys(mapping)).toHaveLength(15);
    const rows = parsed.rows.map((cells) => rowFromMapping(parsed.headers, cells, mapping));
    const first = normalizeQualification(rows[0]!);
    expect(first).toMatchObject({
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
      mbaSemester3: null,
      mbaSemester4: null,
    });
    expect(placementDisplayValue(first.mbaSemester3)).toBe("—");
    expect(placementDisplayValue(first.mbaSemester4)).toBe("—");
    const fresh = reviewPlacementImportRows(rows, []);
    expect(fresh.every((row) => row.status === "UNMATCHED")).toBe(true);
    expect(placementPreviewCounts({ matched: 0, unmatched: 40, needsReview: 0, invalid: 0 })).toEqual({
      ready: 40,
      needsReview: 0,
      invalid: 0,
    });
    const firstPass = simulatePlacementImport(rows, []);
    expect(firstPass.created).toBe(40);
    expect(firstPass.reused).toBe(0);
    expect(firstPass.attention).toBe(0);
    expect(uniqueStudentIds(firstPass.outcomes.map((outcome) => outcome.studentId))).toHaveLength(40);
    const secondPass = simulatePlacementImport(rows, firstPass.identities);
    expect(secondPass.created).toBe(0);
    expect(secondPass.reused).toBe(40);
    expect(uniqueStudentIds(secondPass.outcomes.map((outcome) => outcome.studentId))).toHaveLength(40);
    const existing = identity({ studentId: "aarav", fullName: "Aarav Krishnan", campus: "ALU", recordKind: "academic" });
    expect(matchQualification(rows[0]!, [existing]).status).toBe("MATCHED");
    expect(simulatePlacementImport([rows[0]!], [existing]).reused).toBe(1);
    const twin = identity({ studentId: "aarav-2", fullName: "Aarav Krishnan", campus: "ALU" });
    expect(matchQualification(rows[0]!, [existing, twin]).status).toBe("NEEDS_REVIEW");
    expect(matchQualification(input({ name: "" }), []).status).toBe("INVALID");
    expect(placementImportResultMessage(38, 2)).toBe("38 students imported. 2 need attention");
    expect(placementImportResultMessage(40, 0)).toBe("40 students imported");
  });
});

function emptyFilter() {
  return {
    name: "",
    campuses: [] as Array<"ALU" | "MUST">,
    campusNotSet: false,
    years: [] as Array<"First Year" | "Second Year">,
    specializations: [] as Array<"Finance" | "Marketing" | "HR" | "Systems" | "Logistics">,
    sections: [] as Array<"Alpha" | "Beta" | "Delta" | "Gamma" | "Epsilon">,
    houses: [] as Array<"Phoenix" | "Peregrine" | "Pegasus" | "Raptors" | "Cerberus" | "Loxodont" | "Leviathans" | "Cretanbull" | "T-rex" | "Centaurs">,
    houseNotAssigned: false,
    mentorIds: [] as string[],
    mentorNotAssigned: false,
    tenthPercentage: null,
    twelfthPercentage: null,
    ugDegree: "",
    ugCollege: "",
    ugCgpa: null,
    ugPercentage: null,
    mbaSemester1: null,
    mbaSemester2: null,
    mbaSemester3: null,
    mbaSemester4: null,
  };
}

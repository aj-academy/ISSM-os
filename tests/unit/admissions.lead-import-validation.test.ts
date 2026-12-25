import { describe, expect, it } from "vitest";
import {
  applyLeadImportOptionalPolicy,
  discardLeadImportOptionalWarnings,
  LEAD_IMPORT_DEFAULT_SOURCE,
  LEAD_IMPORT_SINGLE_NAME_LAST,
  splitStudentName,
  validateLeadImportRow,
  type LeadImportLookupMaps,
} from "@/lib/admissions/lead-import-validation";
import { applyImportColumnMapping, suggestImportColumnMapping, validateImportColumnMapping } from "@/lib/admissions/import-column-mapping";
import { admissionLeadDisplayName } from "@/types/admissions";

function emptyLookups(): LeadImportLookupMaps {
  return {
    programmesByCode: new Map(),
    offeringsByCode: new Map(),
    counsellorsByEmail: new Map(),
  };
}

describe("college lead import validation", () => {
  it("accepts Name + Mobile only as READY", () => {
    const result = validateLeadImportRow(
      { student_name: "Ravi", mobile: "9361489738" },
      emptyLookups(),
      null,
    );
    expect(result.status).toBe("VALID");
    expect(result.normalized.firstName).toBe("Ravi");
    expect(result.normalized.lastName).toBe(LEAD_IMPORT_SINGLE_NAME_LAST);
    expect(result.normalized.source).toBe(LEAD_IMPORT_DEFAULT_SOURCE);
  });

  it("accepts single-word Name as READY", () => {
    for (const name of ["RAVI", "ROJA", "Mohamed Taufik", "Jai Shankar"]) {
      const result = validateLeadImportRow(
        { student_name: name, mobile: "9361489738" },
        emptyLookups(),
        null,
      );
      expect(result.status).toBe("VALID");
      expect(result.normalized.firstName).toBeTruthy();
    }
    expect(splitStudentName("Ravi").lastName).toBe(LEAD_IMPORT_SINGLE_NAME_LAST);
    expect(admissionLeadDisplayName({ first_name: "Ravi", last_name: "-" })).toBe("Ravi");
    expect(
      admissionLeadDisplayName({ first_name: "nikhilesh", last_name: "b" }),
    ).toBe("Nikhilesh B");
  });

  it("marks missing Name or Mobile as INVALID", () => {
    expect(
      validateLeadImportRow({ mobile: "9361489738" }, emptyLookups(), null).status,
    ).toBe("INVALID");
    expect(
      validateLeadImportRow({ student_name: "Ravi" }, emptyLookups(), null).status,
    ).toBe("INVALID");
  });

  it("keeps blank programme READY and unknown programme as NEEDS_REVIEW", () => {
    const blank = validateLeadImportRow(
      { student_name: "Ravi", mobile: "9361489738" },
      emptyLookups(),
      null,
    );
    expect(blank.status).toBe("VALID");

    const unknown = validateLeadImportRow(
      { student_name: "Ravi", mobile: "9361489738", programme_code: "mba" },
      emptyLookups(),
      null,
    );
    expect(unknown.status).toBe("NEEDS_REVIEW");
    expect(unknown.reason).toMatch(/Programme "mba" needs mapping/i);
    expect(unknown.normalized.programmeId).toBeNull();

    const discarded = discardLeadImportOptionalWarnings(unknown.normalized);
    expect(discarded.unresolved).toBeUndefined();
    expect(discarded.programmeId).toBeNull();
  });

  it("clears only unresolved optional fields when explicitly selected during preview", () => {
    const warnings = validateLeadImportRow({
      student_name: "Ravi", mobile: "9361489738", email: "invalid", programme_code: "unknown",
      college_name: "Example College", college_degree: "B.Com",
    }, emptyLookups(), null);
    expect(applyLeadImportOptionalPolicy(warnings, false)).toBe(warnings);
    const ready = applyLeadImportOptionalPolicy(warnings, true);
    expect(ready.status).toBe("VALID");
    expect(ready.normalized).toMatchObject({ firstName: "Ravi", mobile: "9361489738", email: null, programmeId: null, collegeName: "Example College", collegeDegree: "B.Com" });
    expect(ready.normalized.unresolved).toBeUndefined();
    expect(ready.reason).toContain("Optional values cleared");
    const blocked = validateLeadImportRow({ student_name: "Ravi", email: "invalid" }, emptyLookups(), null);
    expect(applyLeadImportOptionalPolicy(blocked, true)).toBe(blocked);
    expect(blocked.status).toBe("INVALID");
  });

  it("treats unknown offering and counsellor as NEEDS_REVIEW, not INVALID", () => {
    const result = validateLeadImportRow(
      {
        student_name: "Ravi",
        mobile: "9361489738",
        offering_code: "mba",
        counsellor_email: "jai19112k@gmail.com",
      },
      emptyLookups(),
      null,
      { validateCounsellorColumn: true },
    );
    expect(result.status).toBe("NEEDS_REVIEW");
    expect(result.reason).toMatch(/Offering "mba" needs mapping/i);
    expect(result.reason).toMatch(/Counsellor not found/i);
  });

  it("allows blank email and counsellor", () => {
    const result = validateLeadImportRow(
      { student_name: "Roja", mobile: "9361489739", email: "" },
      emptyLookups(),
      null,
    );
    expect(result.status).toBe("VALID");
    expect(result.normalized.counsellorUserId).toBeNull();
  });

  it("warns on malformed email without blocking Name + Mobile", () => {
    const result = validateLeadImportRow(
      { student_name: "Roja", mobile: "9361489739", email: "not-an-email" },
      emptyLookups(),
      null,
    );
    expect(result.status).toBe("NEEDS_REVIEW");
    expect(result.reason).toMatch(/Email appears invalid/i);
  });

  it("defaults missing source and maps known aliases", () => {
    const missing = validateLeadImportRow(
      { student_name: "Ravi", mobile: "9361489738" },
      emptyLookups(),
      null,
    );
    expect(missing.normalized.source).toBe("MANUAL_IMPORT");

    const walkIn = validateLeadImportRow(
      { student_name: "Ravi", mobile: "9361489738", source: "Walk-in" },
      emptyLookups(),
      null,
    );
    expect(walkIn.status).toBe("VALID");
    expect(walkIn.normalized.source).toBe("WALK_IN");
  });

  it("requires only Name + Mobile in column mapping", () => {
    expect(
      validateImportColumnMapping({
        Name: "student_name",
        "Mobile Number": "mobile",
      }),
    ).toBeNull();
    expect(
      validateImportColumnMapping({
        Name: "student_name",
      }),
    ).toMatch(/Mobile/i);
  });

  it("passes optional college name and dept/degree through as free text", () => {
    const result = validateLeadImportRow(
      {
        student_name: "Ravi",
        mobile: "9361489738",
        college_name: "Loyola College",
        dept: "B.Com",
      },
      emptyLookups(),
      null,
    );
    expect(result.status).toBe("VALID");
    expect(result.normalized.collegeName).toBe("Loyola College");
    expect(result.normalized.collegeDegree).toBe("B.Com");
  });

  it("automatically maps the downloadable template, degree and department header variants without losing data", () => {
    for (const departmentHeader of ["College Degree / Dept", "College Degree / Department", "Degree / Dept", "Department / Degree", "Department", "Departments", "College Degree"]) {
      const raw = { Name: "Example Student", "Mobile Number": "9876543210", "College Name": "Example College", [departmentHeader]: "Commerce" };
      const mapping = suggestImportColumnMapping(Object.keys(raw));
      expect(mapping["College Name"]).toBe("college_name");
      expect(mapping[departmentHeader]).toBe("college_degree");
      expect(validateImportColumnMapping(mapping)).toBeNull();
      const result = validateLeadImportRow(applyImportColumnMapping(raw, mapping), emptyLookups(), null);
      expect(result.status).toBe("VALID");
      expect(result.normalized).toMatchObject({ collegeName: "Example College", collegeDegree: "Commerce" });
    }
    const legacy = validateLeadImportRow({ student_name: "Example Student", mobile: "9876543210", college_name: "Example College", college_degree_dept: "Commerce" }, emptyLookups(), null);
    expect(legacy.normalized).toMatchObject({ collegeName: "Example College", collegeDegree: "Commerce" });
    const missing = suggestImportColumnMapping(["Student Name", "Mobile Number", "status", "reason", "existing_lead_id"]);
    expect(Object.values(missing)).not.toContain("college_name");
    expect(Object.values(missing)).not.toContain("college_degree");
  });

  it("maps College Name and Degree/Dept headers for import", () => {
    expect(
      validateImportColumnMapping({
        Name: "student_name",
        "Mobile Number": "mobile",
        "College Name": "college_name",
        Dept: "college_degree",
        Email: "email",
        Counsellor: "counsellor_email",
      }),
    ).toBeNull();
  });
});

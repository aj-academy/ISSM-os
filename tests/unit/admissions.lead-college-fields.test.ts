import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { admissionLeadInputSchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("lead college name / degree fields", () => {
  it("accepts optional free-text college fields on create schema", () => {
    const parsed = admissionLeadInputSchema.parse({
      firstName: "Asha",
      lastName: "Kumar",
      mobile: "9876543210",
      source: "OTHER",
      collegeName: "Any College Typed Freely",
      collegeDegree: "B.Sc Chemistry Dept",
    });
    expect(parsed.collegeName).toBe("Any College Typed Freely");
    expect(parsed.collegeDegree).toBe("B.Sc Chemistry Dept");
  });

  it("allows blank last name and stores import sentinel", () => {
    const parsed = admissionLeadInputSchema.parse({
      firstName: "Ravi",
      lastName: "",
      mobile: "9876543210",
      source: "OTHER",
    });
    expect(parsed.lastName).toBe("-");
  });

  it("wires modal free-text inputs, service, CRM, and migration", () => {
    const modal = read("src/components/admissions/new-lead-modal.tsx");
    const service = read("src/server/services/admissions/leads.ts");
    const crm = read("src/components/admissions/lead-crm-workspace.tsx");
    const migration = read(
      "supabase/migrations/20261212183000_admissions_lead_college_name_degree.sql",
    );

    expect(modal).toContain('name="collegeName"');
    expect(modal).toContain('name="collegeDegree"');
    expect(modal).toContain("Type college name");
    expect(modal).toContain("Type degree or department");
    expect(modal).not.toContain("ADMISSION_LEAD_COLLEGE_NAME_OPTIONS");
    expect(modal).toContain("Optional.");
    expect(service).toContain("college_name");
    expect(service).toContain("college_degree");
    expect(crm).toContain("College name");
    expect(crm).toContain("College degree");
    expect(migration).toContain("add column if not exists college_name");
    expect(migration).toContain("add column if not exists college_degree");
  });
});

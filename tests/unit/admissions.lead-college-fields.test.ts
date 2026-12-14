import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMISSION_LEAD_COLLEGE_DEGREE_OPTIONS,
  ADMISSION_LEAD_COLLEGE_NAME_OPTIONS,
  ADMISSION_LEAD_COLLEGE_OTHER,
} from "@/lib/admissions/lead-college-options";
import { admissionLeadInputSchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("lead college name / degree fields", () => {
  it("exposes closed dropdown lists with Other", () => {
    expect(ADMISSION_LEAD_COLLEGE_NAME_OPTIONS).toContain(ADMISSION_LEAD_COLLEGE_OTHER);
    expect(ADMISSION_LEAD_COLLEGE_DEGREE_OPTIONS).toContain("BBA");
    expect(ADMISSION_LEAD_COLLEGE_DEGREE_OPTIONS).toContain(ADMISSION_LEAD_COLLEGE_OTHER);
  });

  it("accepts optional college fields on create schema", () => {
    const parsed = admissionLeadInputSchema.parse({
      firstName: "Asha",
      lastName: "Kumar",
      mobile: "9876543210",
      source: "OTHER",
      collegeName: "Loyola College",
      collegeDegree: "B.Com",
    });
    expect(parsed.collegeName).toBe("Loyola College");
    expect(parsed.collegeDegree).toBe("B.Com");
  });

  it("wires modal, service, CRM, and migration", () => {
    const modal = read("src/components/admissions/new-lead-modal.tsx");
    const service = read("src/server/services/admissions/leads.ts");
    const crm = read("src/components/admissions/lead-crm-workspace.tsx");
    const migration = read(
      "supabase/migrations/20261212183000_admissions_lead_college_name_degree.sql",
    );

    expect(modal).toContain("collegeName");
    expect(modal).toContain("collegeDegree");
    expect(modal).toContain("ADMISSION_LEAD_COLLEGE_NAME_OPTIONS");
    expect(service).toContain("college_name");
    expect(service).toContain("college_degree");
    expect(crm).toContain("College name");
    expect(crm).toContain("College degree");
    expect(migration).toContain("add column if not exists college_name");
    expect(migration).toContain("add column if not exists college_degree");
  });
});

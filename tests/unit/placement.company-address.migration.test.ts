import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function read(relative: string) {
  return readFileSync(path.join(ROOT, relative), "utf8");
}

describe("placement company address migration", () => {
  const sql = read("supabase/migrations/20261113121000_placement_company_address.sql");
  const types = read("src/types/placement.ts");
  const validation = read("src/lib/validation/placement.ts");
  const service = read("src/server/services/placement/companies.ts");
  const form = read("src/components/placement/company-form.tsx");
  const profile = read("src/components/placement/company-profile.tsx");

  it("adds a nullable company_address without destructive changes", () => {
    expect(sql).toContain("add column if not exists company_address text");
    expect(sql).toContain("placement_companies_company_address_len");
    expect(sql).not.toMatch(/drop table/i);
    expect(sql).not.toMatch(/drop column/i);
  });

  it("wires company_address through types, validation, list select, and UI", () => {
    expect(types).toContain("company_address: string | null");
    expect(validation).toContain("companyAddress: optionalTrimmed(500)");
    expect(service).toContain("company_address");
    expect(service).toContain("contact_person_name");
    expect(service).toContain("contact_person_role");
    expect(service).toContain("internal_notes");
    expect(service).toContain("company_address: data.companyAddress");
    expect(form).toContain('name="companyAddress"');
    expect(form).toContain('label="Company Address"');
    expect(form).toContain('label="HR / Contact Person Name"');
    expect(form).toContain('label="Contact Phone Number"');
    expect(profile).toContain("company.company_code");
    expect(profile).toContain("company.company_address");
    expect(profile).toContain("HR / Contact");
  });
});

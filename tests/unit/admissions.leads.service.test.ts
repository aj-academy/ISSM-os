import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const leads = read("src/server/services/admissions/leads.ts");
const actions = read("src/server/actions/admissions-leads.ts");
const authz = read("src/server/authz/admissions.ts");
const access = read("src/lib/admissions/access.ts");
const types = read("src/types/admissions.ts");

describe("admissions leads service contracts", () => {
  it("requires lead writer authz and resolves institution from session", () => {
    expect(leads).toContain("requireAdmissionsLeadsWriter");
    expect(leads).toContain("resolveInstitutionId");
    expect(authz).toContain("requireAdmissionsLeadsWriter");
    expect(access).toContain("canManageAdmissionsLeads");
    // Manual create uses the service-role intake resolver (same as imports/API intake).
    expect(leads).toContain("admissions_intake_resolve_and_create_lead");
  });

  it("creates leads and converts via atomic RPCs reusing Phase 3A applications", () => {
    expect(leads).toContain("admissions_intake_resolve_and_create_lead");
    expect(leads).toContain('rpc("convert_admission_lead"');
    expect(leads).toContain("canManageApplications");
    expect(leads).toContain("ADMISSION_LEAD_TRANSITIONS");
    expect(types).toContain("ADMISSION_LEAD_CONVERTIBLE_STATUSES");
  });

  it("implements duplicate awareness, follow-ups, assignment and idempotent conversion", () => {
    expect(leads).toContain("searchLeadDuplicates");
    expect(leads).toContain("addLeadFollowup");
    expect(leads).toContain("assignLead");
    expect(leads).toContain('if (existing.status === "CONVERTED")');
    expect(leads).toContain("admission_applicants");
  });

  it("audits lead lifecycle without hard deletes", () => {
    expect(leads).toContain("LEAD_UPDATED");
    expect(leads).toContain("LEAD_STATUS_CHANGED");
    expect(leads).toContain("LEAD_ASSIGNED");
    expect(leads).toContain("LEAD_FOLLOWUP_ADDED");
    expect(leads).toContain("LEAD_DELETED");
    expect(leads).toContain("admission_deleted_leads");
    expect(leads).toContain("deleted_at");
    // Soft-delete/archive only — no Supabase hard deletes.
    expect(leads).not.toMatch(/\.delete\(/);
    expect(actions).not.toMatch(/\.delete\(/);
    expect(actions).toContain("deleteLeadAction");
    expect(actions).toContain("bulkDeleteLeadsAction");
  });
});

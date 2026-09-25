import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const applicants = read("src/server/services/admissions/applicants.ts");
const applications = read("src/server/services/admissions/applications.ts");
const actions = read("src/server/actions/admissions-applications.ts");
const authz = read("src/server/authz/admissions.ts");
const access = read("src/lib/admissions/access.ts");
const types = read("src/types/admissions.ts");

describe("admissions applicant/application service contracts", () => {
  it("requires writer authz and resolves institution from session", () => {
    expect(applicants).toContain("requireAdmissionsApplicationsWriter");
    expect(applications).toContain("requireAdmissionsApplicationsWriter");
    expect(applicants).toContain("resolveInstitutionId");
    expect(applications).toContain("resolveInstitutionId");
    expect(authz).toContain("requireAdmissionsApplicationsWriter");
    expect(access).toContain("canManageAdmissionsApplications");
    expect(applicants).not.toContain("createServiceRoleClient");
    expect(applications).not.toContain("createServiceRoleClient");
  });

  it("creates applications through atomic RPC and blocks invalid transitions", () => {
    expect(applications).toContain('rpc("create_admission_application"');
    expect(applications).toContain('rpc("submit_admission_application"');
    expect(applications).toContain('rpc("cancel_admission_application"');
    expect(applications).toContain("ADMISSION_APPLICATION_TRANSITIONS");
    expect(applications).toContain("assertTransition");
    expect(applications).toContain("OPEN programme offerings");
    expect(types).toContain('DRAFT: ["SUBMITTED", "CANCELLED"]');
  });

  it("implements duplicate applicant and same-offering duplicate prevention", () => {
    expect(applicants).toContain("findDuplicateApplicant");
    expect(applicants).toContain("An active applicant with this email and mobile already exists");
    expect(applications).toContain("An active application already exists for this programme offering");
    expect(applications).toContain('.in("status", ["DRAFT", "SUBMITTED"])');
  });

  it("audits applicant and application lifecycle without hard deletes", () => {
    expect(applicants).toContain("APPLICANT_CREATED");
    expect(applicants).toContain("APPLICANT_UPDATED");
    expect(applicants).toContain("APPLICANT_ARCHIVED");
    expect(applications).toContain("APPLICATION_UPDATED");
    expect(applicants).not.toMatch(/\.delete\(/);
    expect(applications).not.toMatch(/\.delete\(/);
    expect(actions).not.toMatch(/deleteApplicant|deleteApplication/);
  });

  it("supports search and institution-scoped listing", () => {
    expect(applicants).toContain("searchApplicants");
    expect(applications).toContain("listApplications");
    expect(applications).toContain("getApplication");
    expect(applications).toContain("sanitizeSearchTerm");
    expect(applicants).toContain('.eq("institution_id", ctx.session.user.institution_id)');
    expect(applications).toContain('.eq("institution_id", ctx.session.user.institution_id)');
  });
});

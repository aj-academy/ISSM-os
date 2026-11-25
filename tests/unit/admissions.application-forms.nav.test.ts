import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("application forms navigation", () => {
  it("places Application Forms directly under Applications for writers", () => {
    for (const role of ["Admissions Admin", "Admissions Manager", "Counsellor"]) {
      const links = getAdmissionsNavLinks(role === "Admissions Admin", role !== "Counsellor", role);
      const keys = links.map((link) => link.key);
      const applications = keys.indexOf("applications");
      const forms = keys.indexOf("application-forms");
      expect(forms).toBe(applications + 1);
      expect(links[forms]?.href).toBe("/admissions/applications/forms");
      expect(links[forms]?.label).toBe("Application Forms");
    }
  });

  it("shows the existing forms route to reviewers and hides it from interview panels", () => {
    const reviewer = getAdmissionsNavLinks(false, false, "Application Reviewer");
    expect(reviewer.some((link) => link.key === "application-forms")).toBe(true);
    const panel = getAdmissionsNavLinks(false, false, "Interview Panel Member");
    expect(panel.some((link) => link.key === "application-forms")).toBe(false);
    const auditor = getAdmissionsNavLinks(false, false, "Admissions Auditor");
    expect(auditor.some((link) => link.key === "application-forms")).toBe(false);
  });

  it("keeps form management on the existing route and services", () => {
    const workspace = read("src/components/admissions/application-forms-workspace.tsx");
    const service = read("src/server/services/admissions/application-forms.ts");
    expect(workspace).toContain("Create Form");
    expect(workspace).toContain("Duplicate");
    expect(workspace).toContain("Copy public link");
    expect(workspace).toContain("Unpublish");
    expect(workspace).toContain("Archive");
    expect(workspace).toContain("Restore");
    expect(workspace).not.toContain("Confirm delete");
    expect(service).toContain("Permanent delete is not available");
    expect(service).toContain("This form has submissions");
    expect(service).not.toContain("from(\"admission_forms\")\n    .delete()");
  });
});

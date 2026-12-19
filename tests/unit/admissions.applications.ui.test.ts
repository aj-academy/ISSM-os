import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/applications-workspace.tsx");
const detail = read("src/components/admissions/application-detail.tsx");
const completeModal = read("src/components/admissions/application-complete-modal.tsx");
const listPage = read("src/app/(protected)/admissions/applications/page.tsx");
const detailPage = read(
  "src/app/(protected)/admissions/applications/[applicationId]/page.tsx",
);
const applicantPage = read(
  "src/app/(protected)/admissions/applicants/[applicantId]/page.tsx",
);
const nav = read("src/lib/navigation/module-links.ts");
const dashboard = read("src/app/(protected)/admissions/dashboard/page.tsx");

describe("admissions applications UI contracts", () => {
  it("opens a direct new application form with identity matching", () => {
    expect(workspace).toContain("New Application");
    expect(workspace).toContain("new-application-form");
    expect(workspace).toContain("Save draft");
    expect(workspace).toContain("Submit application");
    expect(workspace).toContain("Use existing");
    expect(workspace).toContain("searchApplicantsAction");
    expect(workspace).toContain("Other intake");
    expect(workspace).toContain("Bulk Import");
    expect(workspace).not.toContain("Online Forms");
    expect(workspace).toContain("Intake Inbox");
    expect(workspace).not.toContain("Search applicant");
    expect(workspace).toContain("OPEN offering");
    expect(workspace).toContain("AdmissionsPageHeader");
    expect(workspace).toContain("AdmissionsSectionCard");
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain("AdmissionsDatePicker");
    expect(workspace).not.toContain('type="date"');
    expect(workspace).not.toContain("All cycles · All programmes");
    expect(workspace).not.toContain('title="Applications"');
    expect(workspace).not.toContain("AdmissionsDataTable");
    expect(workspace).not.toMatch(/from \"@\/components\/ui\/card\"/);
    expect(workspace).not.toMatch(/dummy|mock applicant|fake application/i);
  });

  it("renders list filters and detail actions for valid statuses only", () => {
    expect(workspace).toContain("Apply filters");
    expect(workspace).toContain("cycleId");
    expect(workspace).toContain("intakeId");
    expect(workspace).toContain("programmeId");
    expect(workspace).toContain("No applications match these filters");
    const detailSurface = `${detail}\n${completeModal}`;
    expect(detailSurface).toContain("Save draft");
    expect(detailSurface).toContain("Submit application");
    expect(detailSurface).toContain("Cancel application");
    expect(detail).toContain("ADMISSION_APPLICATION_TRANSITIONS");
    expect(detail).toContain("Current stage");
    expect(detail).toContain("Next action");
    expect(detail).toContain("Blockers");
  });

  it("wires protected routes and navigation", () => {
    expect(listPage).toContain("guardAdmissionsStaffRoute");
    expect(detailPage).toContain("loadApplicationDetailShellJourney");
    expect(applicantPage).toContain("listApplicationsForApplicant");
    expect(nav).toContain('href: "/admissions/applications"');
    expect(nav).toContain('label: "Applications"');
    expect(dashboard).toContain("DashboardMetricsPanel");
    expect(dashboard).toContain("Suspense");
  });
});

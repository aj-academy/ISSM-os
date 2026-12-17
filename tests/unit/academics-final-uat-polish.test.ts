import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics final UAT polish", () => {
  it("removes Academics Admin Companies/Drives that redirected into Placements denial", () => {
    expect(academicsAdminNavLinks.map((l) => l.key)).not.toContain("placement-companies");
    expect(academicsAdminNavLinks.map((l) => l.key)).not.toContain("placement-drives");
  });

  it("coordinator attendance ops deep link renders without requiring report success", () => {
    const page = read("src/app/(protected)/coordinator/attendance/page.tsx");
    expect(page).toContain('tab === "ops"');
    expect(page).toContain("hideTabStrip");
    expect(page).toContain("Pending attendance corrections");
    expect(page).not.toContain("configured && today && report ?");
  });

  it("Create Assessment quick actions land on /new", () => {
    // Admin dashboard was decluttered; creation stays on Assessments workspace + desk subnav + Faculty priority.
    expect(read("src/app/(protected)/academics/admin/page.tsx")).not.toContain(
      'href="/academics/admin/assessments/new"',
    );
    expect(read("src/app/(protected)/faculty/page.tsx")).toContain(
      'href="/academics/faculty/assessments/new"',
    );
    const deskNav = read("src/lib/academics/role-desk-nav.ts");
    expect(deskNav).toContain("Create Assessment");
    expect(deskNav).toContain("/assessments/new");
    const center = read("src/components/academic-assessments/academic-assessment-center-workspace.tsx");
    expect(center).toContain("<AcademicCreateWizard");
  });

  it("marks empty state keeps Marks self-contained without forcing Assessments", () => {
    const marks = read("src/components/academic-marks/marks-list-view.tsx");
    expect(marks).toContain('data-empty-state="none"');
    expect(marks).not.toContain("Open assessments");
  });

  it("student/faculty documents upload uses self owner when available", () => {
    const workspace = read("src/server/services/academic-documents/workspace.ts");
    expect(workspace).toContain("selfOwner");
    expect(workspace).toContain("resolveSelfDocumentOwner");
    const ui = read("src/components/academic-documents/documents-workspace.tsx");
    expect(ui).toContain('data-owner-mode="self"');
    expect(ui).toContain('type="hidden" name="ownerProfileId"');
  });

  it("coordinator pending review tab label is distinct from correction history", () => {
    const tabs = read("src/server/services/attendance/report-workspace.ts");
    expect(tabs).toContain('label: "Pending review"');
    expect(tabs).toContain('label: "Correction History"');
  });
});

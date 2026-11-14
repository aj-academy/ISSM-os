import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  placementsAdminNavLinks,
  placementsCoordinatorNavLinks,
  placementsStudentNavLinks,
} from "@/lib/navigation/module-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";
import { driveWorkspaceModes } from "@/lib/placement/drive-workspace-nav";
import { placementReadableLabel } from "@/lib/placement/display-label";
import {
  placementContextHref,
  placementDefaultSegment,
  placementDriveIdFromLocation,
  placementOperationalHref,
  placementSidebarKeyForTab,
} from "@/lib/placement/operational-nav";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const driveId = "11111111-1111-4111-8111-111111111111";
const companyId = "22222222-2222-4222-8222-222222222222";

describe("placement operations sidebar", () => {
  it("shows shared operational sidebar; Team is Head-only", () => {
    const sharedLabels = [
      "Dashboard",
      "Student Data",
      "Companies",
      "Placement Drives",
      "Offers & Joining",
      "Reports",
    ];
    expect(resolveSidebarLinks("Placement Head", "PLACEMENTS").map((link) => link.label)).toEqual([
      ...sharedLabels,
      "Team",
    ]);
    expect(
      resolveSidebarLinks("Placement Coordinator", "PLACEMENTS").map((link) => link.label),
    ).toEqual(sharedLabels);
    expect(placementsAdminNavLinks.map((link) => link.href)).toEqual([
      "/placements/dashboard",
      "/placements/student-data",
      "/placements/companies",
      "/placements/drives",
      "/placements/offers",
      "/placements/reports",
      "/placements/team",
    ]);
    expect(placementsAdminNavLinks.map((link) => link.label)).not.toContain("Students");
    expect(placementsCoordinatorNavLinks.map((link) => link.label)).not.toContain("Students");
    expect(placementsCoordinatorNavLinks.map((link) => link.key)).not.toContain("placement-team");
    expect(placementsAdminNavLinks.map((link) => link.key)).toContain("placement-team");
  });

  it("leaves the student sidebar unchanged", () => {
    expect(placementsStudentNavLinks.map((link) => link.label)).toEqual([
      "Dashboard",
      "Opportunities",
      "My Placement Journey",
      "Offers",
    ]);
    expect(resolveSidebarLinks("Student", "PLACEMENTS").map((link) => link.href)).toEqual(
      placementsStudentNavLinks.map((link) => link.href),
    );
  });

  it("keeps the open drive when moving between operational pages", () => {
    const pathName = `/placements/drives/${driveId}/registrations`;
    expect(placementDriveIdFromLocation(pathName, "")).toBe(driveId);
    expect(placementOperationalHref("placement-students", pathName, "")).toBe(
      `/placements/drives/${driveId}/registrations`,
    );
    expect(placementOperationalHref("placement-hiring", pathName, "")).toBe(
      `/placements/drives/${driveId}/final-selection`,
    );
    expect(placementOperationalHref("placement-offers", pathName, "")).toBe(
      `/placements/offers?driveId=${encodeURIComponent(driveId)}`,
    );
  });

  it("filters drives by company and clears an incompatible drive", () => {
    expect(
      placementContextHref({
        section: "students",
        companyId,
        driveId: null,
        segment: "registrations",
      }),
    ).toBe(`/placements/drives?companyId=${companyId}`);
    expect(
      placementContextHref({
        section: "hiring",
        companyId,
        driveId,
        segment: "selection-stages",
      }),
    ).toBe(`/placements/drives/${driveId}/selection-stages`);
    expect(
      placementOperationalHref("placement-offers", "/placements/students", `companyId=${companyId}`),
    ).toBe(`/placements/offers?companyId=${encodeURIComponent(companyId)}`);
    expect(placementDefaultSegment("students")).toBe("registrations");
    expect(placementDefaultSegment("hiring")).toBe("final-selection");
    expect(placementDefaultSegment("offers")).toBe("offers");
    expect(
      placementContextHref({
        section: "students",
        companyId,
        driveId,
        segment: placementDefaultSegment("students"),
      }),
    ).toBe(`/placements/drives/${driveId}/registrations`);
  });

  it("reuses the existing drive sections and drops the duplicate primary tabs", () => {
    expect(driveWorkspaceModes("students").map((mode) => mode.label)).toEqual([
      "Candidate Pool",
      "Students",
      "Attendance",
    ]);
    expect(driveWorkspaceModes("hiring").map((mode) => mode.label)).toEqual([
      "Stages",
      "Final Result",
    ]);
    expect(driveWorkspaceModes("outcomes").map((mode) => mode.label)).toEqual(["Offers & Joining"]);
    expect(placementSidebarKeyForTab("eligibility")).toBe("placement-drives");
    expect(placementSidebarKeyForTab("attendance")).toBe("placement-drives");
    expect(placementSidebarKeyForTab("interviews")).toBe("placement-drives");
    expect(placementSidebarKeyForTab("final-selection")).toBe("placement-drives");
    expect(placementSidebarKeyForTab("selection-stages")).toBe("placement-drives");
    expect(placementSidebarKeyForTab("joining")).toBe("placement-offers");
    expect(placementSidebarKeyForTab("overview")).toBe("placement-drives");

    const chrome = read("src/components/placement/drive-workspace-chrome.tsx");
    expect(chrome).toContain("DRIVE_SIMPLIFIED_SHELL_TABS");
    expect(chrome).toContain("PlacementDriveContextBar");
    const drives = read("src/components/placement/drive-workspace.tsx");
    expect(drives).toContain('title="View / Manage"');
    expect(drives).toContain('label="Open"');
    expect(drives).toContain('label="Close registration"');
    expect(drives).toContain('label="Start"');
    expect(drives).toContain('label="Complete"');
    expect(drives).toContain('triggerContent="Cancel drive"');
  });

  it("shows company and drive names without demo prefixes", () => {
    expect(placementReadableLabel("DEMO Nova Systems")).toBe("Nova Systems");
    expect(placementReadableLabel("DEMO_NOVA")).toBe("NOVA");
    expect(placementReadableLabel("UAT Manual Opportunity")).toBe("Manual Opportunity");
    expect(placementReadableLabel("TCS")).toBe("TCS");
  });

  it("keeps deep links and does not add a company-code generator", () => {
    for (const child of [
      "eligibility",
      "registrations",
      "attendance",
      "selection-stages",
      "assessments",
      "interviews",
      "final-selection",
      "offers",
      "joining",
    ]) {
      const page = read(`src/app/(protected)/placements/drives/[driveId]/${child}/page.tsx`);
      expect(page, child).toContain("DriveWorkspaceChrome");
      expect(page, child).toContain(`activeTab="${child}"`);
    }
    const form = read("src/components/placement/company-form.tsx");
    const companies = read("src/server/services/placement/companies.ts");
    const migration = read("supabase/migrations/20260916104500_placements_companies.sql");
    expect(form).toContain("Company ID");
    expect(form).not.toContain('name="companyCode"');
    expect(form).not.toContain("They are not shown to students");
    expect(companies).not.toContain("company_code: data.companyCode");
    expect(migration).toContain("company_code text not null");
    expect(migration).not.toContain("nextval");
    const modal = read("src/components/placement/placement-modal.tsx");
    expect(modal).not.toContain("overflow-y-auto px-5");
  });
});

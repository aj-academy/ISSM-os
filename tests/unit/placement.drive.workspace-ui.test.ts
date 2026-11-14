import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DRIVE_WORKSPACE_TABS,
  driveWorkspaceHref,
  driveWorkspaceTabs,
} from "@/lib/placement/drive-workspace-nav";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement drive workspace foundation (UI-1)", () => {
  it("builds separate assessment and selection-stage URLs for a drive", () => {
    const driveId = "11111111-1111-1111-1111-111111111111";
    expect(driveWorkspaceHref(driveId, "overview")).toBe(`/placements/drives/${driveId}`);
    expect(driveWorkspaceHref(driveId, "assessments")).toBe(
      `/placements/drives/${driveId}/assessments`,
    );
    expect(driveWorkspaceHref(driveId, "selection-stages")).toBe(
      `/placements/drives/${driveId}/selection-stages`,
    );
    expect(driveWorkspaceHref(driveId, "eligibility")).toBe(
      `/placements/drives/${driveId}/eligibility`,
    );
  });

  it("exposes P1–P11 workspace tabs including Final Selection, Offers, and Joining", () => {
    const keys = DRIVE_WORKSPACE_TABS.map((tab) => tab.key);
    expect(keys).toEqual([
      "overview",
      "eligibility",
      "registrations",
      "attendance",
      "assessments",
      "selection-stages",
      "interviews",
      "final-selection",
      "offers",
      "joining",
    ]);
    expect(driveWorkspaceTabs("abc").some((tab) => tab.key === "interviews")).toBe(true);
    expect(driveWorkspaceHref("abc", "interviews")).toBe("/placements/drives/abc/interviews");
    expect(driveWorkspaceTabs("abc").some((tab) => tab.key === "final-selection")).toBe(true);
    expect(driveWorkspaceHref("abc", "final-selection")).toBe(
      "/placements/drives/abc/final-selection",
    );
    expect(driveWorkspaceTabs("abc").some((tab) => tab.key === "offers")).toBe(true);
    expect(driveWorkspaceHref("abc", "offers")).toBe("/placements/drives/abc/offers");
    expect(driveWorkspaceTabs("abc").some((tab) => tab.key === "joining")).toBe(true);
    expect(driveWorkspaceHref("abc", "joining")).toBe("/placements/drives/abc/joining");
  });

  it("gives Assessments and Selection Stages separate Link targets in the drive list actions", () => {
    const workspace = read("src/components/placement/drive-workspace.tsx");
    expect(workspace).toContain("placementDriveManageHref");
    expect(workspace).toContain('title="View / Manage"');
    expect(workspace).toContain("registration_opens_at");
    expect(workspace).toContain("Not set");
    expect(workspace).toContain('title="Schedule"');
    expect(workspace).not.toMatch(
      /asChild>\s*<Link[^>]+assessments[\s\S]*?<Link[^>]+selection-stages/,
    );
    expect(workspace).not.toContain('/eligibility">Eligibility');
    expect(workspace).toContain('label="Open"');
    expect(workspace).toContain("Confirm cancel");
  });

  it("renders Drive Overview route with workspace chrome and tabs", () => {
    const overviewPage = read("src/app/(protected)/placements/drives/[driveId]/page.tsx");
    const chrome = read("src/components/placement/drive-workspace-chrome.tsx");
    const overview = read("src/components/placement/drive-overview.tsx");
    expect(overviewPage).toContain("DriveWorkspaceChrome");
    expect(overviewPage).toContain('activeTab="overview"');
    expect(overviewPage).toContain("getPlacementDrive");
    expect(overviewPage).toContain('guardModuleRoleRoute("PLACEMENTS"');
    expect(overviewPage).toContain("PLACEMENT_COORDINATOR");
    expect(overviewPage).not.toContain("STUDENT");
    expect(chrome).toContain('aria-label="Drive workspace"');
    expect(chrome).toContain("aria-current");
    expect(chrome).toContain("Back to Drives");
    expect(overview).toContain("Operations");
    expect(overview).not.toMatch(/Interview/i);
  });

  it("applies drive workspace chrome to all P3–P11 child pages", () => {
    const children = [
      "eligibility",
      "registrations",
      "attendance",
      "assessments",
      "selection-stages",
      "interviews",
      "final-selection",
      "offers",
      "joining",
    ] as const;
    for (const child of children) {
      const page = read(
        `src/app/(protected)/placements/drives/[driveId]/${child}/page.tsx`,
      );
      expect(page, child).toContain("DriveWorkspaceChrome");
      expect(page, child).toContain(`activeTab="${child}"`);
      expect(page, child).toContain('guardModuleRoleRoute("PLACEMENTS"');
      expect(page, child).not.toContain('"STUDENT"');
    }
  });

  it("provides a Placement-owned status badge using existing labels", () => {
    const badge = read("src/components/placement/placement-status-badge.tsx");
    expect(badge).toContain("PLACEMENT_DRIVE_STATUS_LABELS");
    expect(badge).toContain("PLACEMENT_ASSESSMENT_STATUS_LABELS");
    expect(badge).toContain("PLACEMENT_SELECTION_STAGE_STATUS_LABELS");
    expect(badge).toContain("PlacementDriveStatusBadge");
  });
});

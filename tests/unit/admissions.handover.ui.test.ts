import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function resolve(file: string) {
  return path.resolve(process.cwd(), file);
}

const panelPath = "src/components/admissions/application-student-handover-panel.tsx";
const mappingPanelPath = "src/components/admissions/academic-handover-mapping-panel.tsx";
const workspacePath = "src/components/admissions/confirmed-admissions-workspace.tsx";
const detailPagePath =
  "src/app/(protected)/admissions/confirmed/[confirmationId]/page.tsx";
const settingsPath = "src/app/(protected)/admissions/settings/page.tsx";
const applicationDetailPath = "src/components/admissions/application-detail.tsx";
const applicationPagePath =
  "src/app/(protected)/admissions/applications/[applicationId]/page.tsx";
const applicationTabLoaderPath =
  "src/server/services/admissions/application-detail-tab.ts";

describe("admissions student handover UI contracts", () => {
  it("ships student handover panel with readiness and action", () => {
    expect(existsSync(resolve(panelPath))).toBe(true);
    const panel = read(panelPath);
    expect(panel).toContain("ApplicationStudentHandoverPanel");
    expect(panel).toMatch(/Student handover/i);
    expect(panel).toContain("Academics enrols this student");
    expect(panel).toContain(
      "Academics selects batch, semester, section and house during enrolment.",
    );
    expect(panel).not.toContain("Academic mapping:");
    expect(panel).not.toContain("Hand over to Academics");
    expect(panel).not.toContain("handoverConfirmedAdmissionAction");
    expect(panel).toContain("/academics/admin/students/");
  });

  it("ships academic handover mapping panel in settings", () => {
    expect(existsSync(resolve(mappingPanelPath))).toBe(true);
    const panel = read(mappingPanelPath);
    const settings = read(settingsPath);
    expect(panel).toContain("AcademicHandoverMappingPanel");
    expect(panel).toContain("Save academic mapping");
    expect(settings).toContain("AcademicHandoverMappingPanel");
  });

  it("shows handover status filters and wires detail + application pages", () => {
    const workspace = read(workspacePath);
    const detail = read(detailPagePath);
    const applicationDetail = read(applicationDetailPath);
    const applicationPage = read(applicationPagePath);
    const applicationTabLoader = read(applicationTabLoaderPath);

    expect(workspace).toContain("Handover completed");
    expect(workspace).toContain("Not handed over");
    expect(workspace).toContain("Needs retry");
    expect(workspace).toContain("handoverStatus");
    expect(detail).toContain("ApplicationStudentHandoverPanel");
    expect(applicationDetail).toContain("ApplicationStudentHandoverPanel");
    expect(applicationDetail).toContain("handoverPanel");
    expect(applicationPage).toContain("deferTabPanels");
    expect(applicationTabLoader).toContain("getApplicationHandoverPanel");
  });
});

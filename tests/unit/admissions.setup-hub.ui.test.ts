import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const hub = read("src/components/admissions/setup-hub.tsx");
const workspace = read("src/components/admissions/setup-workspace.tsx");
const settingsPage = read("src/app/(protected)/admissions/settings/page.tsx");
const drawer = read("src/components/admissions/ui/drawer.tsx");

describe("admissions setup hub UI", () => {
  it("renders a compact hub with structure, evaluation, and sources groups", () => {
    expect(settingsPage).toContain("AdmissionsSetupHub");
    expect(settingsPage).toContain("AdmissionsSetupWorkspace");
    expect(settingsPage).toContain("DocumentsSetupPanel");
    expect(settingsPage).toContain("InterviewSetupPanel");
    expect(settingsPage).toContain("EligibilityAssessmentSetupPanel");
    expect(settingsPage).toContain("AdmissionsLeadSourcesSetupPanel");
    expect(hub).toContain("Structure");
    expect(hub).toContain("Evaluation");
    expect(hub).toContain("Sources & Access");
    expect(hub).toContain('title: "Cycles"');
    expect(hub).toContain('title: "Intakes"');
    expect(hub).toContain('title: "Offerings"');
    expect(hub).toContain('title: "Interviews"');
    expect(hub).toContain('title: "Eligibility"');
    expect(hub).toContain('title: "Documents"');
    expect(hub).toContain('title: "Lead Sources"');
    expect(hub).toContain("Admission Cycles");
    expect(hub).toContain("Programme Offerings");
    expect(hub).toContain("wordBreak: \"normal\"");
    expect(hub).toContain("/admissions/assessments");
    expect(hub).toContain("/admissions/settings/communication-permissions");
    expect(hub).toContain("AdmissionsDrawer");
    expect(hub).not.toMatch(/soft archive only|Phase 1–2B|internal database/i);
    expect(hub).not.toContain("break-words");
  });

  it("keeps masters create/edit inside a single panel with modal forms and More status actions", () => {
    expect(workspace).toContain('section?: SetupMastersSection | "all"');
    expect(workspace).toContain("embedded");
    expect(workspace).toContain("AdmissionsModal");
    expect(workspace).toContain("SetupStatusMoreMenu");
    expect(workspace).toContain("useIssmConfirm");
    expect(workspace).not.toMatch(/\bDelete\b/);
    expect(workspace).toContain("Canonical programme");
    expect(workspace).toContain("Seat capacity");
    expect(workspace).toContain("Waitlist capacity");
    expect(drawer).toContain("onBack");
    expect(drawer).toContain("safe-area-inset");
  });
});

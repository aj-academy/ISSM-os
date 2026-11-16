import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function resolve(file: string) {
  return path.resolve(process.cwd(), file);
}

const panelPath = "src/components/admissions/application-admission-panel.tsx";
const workspacePath = "src/components/admissions/confirmed-admissions-workspace.tsx";
const confirmedPagePath = "src/app/(protected)/admissions/confirmed/page.tsx";
const detailPagePath =
  "src/app/(protected)/admissions/confirmed/[confirmationId]/page.tsx";
const letterPagePath =
  "src/app/(protected)/admissions/confirmed/[confirmationId]/letter/page.tsx";
const navPath = "src/lib/navigation/module-links.ts";
const detailPath = "src/components/admissions/application-detail.tsx";

describe("admissions confirmation UI contracts", () => {
  it("ships application admission panel with readiness and confirm/cancel", () => {
    expect(existsSync(resolve(panelPath))).toBe(true);
    const panel = read(panelPath);
    expect(panel).toContain("ApplicationAdmissionPanel");
    expect(panel).toMatch(/Confirmation readiness/i);
    expect(panel).toContain("Confirm admission");
    expect(panel).toContain("AdmissionCancellationForm");
    expect(panel).toContain("ISSM-ADMNO");
    expect(panel).toContain("Awarding University");
    expect(panel).toContain(
      "I confirm that the programme and awarding university are correct.",
    );
    expect(panel).toContain("Assign awarding university");
    expect(panel).toContain("setApplicationAwardingUniversityAction");
    // Assign/confirm gates must use the persisted application university id, not
    // the in-progress select value (which previously unmounted Save on change).
    expect(panel).toContain("persistedUniversityId");
    expect(panel).toMatch(
      /needsUniversityBeforeConfirm[\s\S]*!persistedUniversityId/,
    );
    expect(panel).toMatch(
      /canManage && panel\.canConfirm && persistedUniversityId/,
    );
  });

  it("lists confirmed admissions and exposes letter pages", () => {
    expect(existsSync(resolve(workspacePath))).toBe(true);
    expect(existsSync(resolve(confirmedPagePath))).toBe(true);
    expect(existsSync(resolve(detailPagePath))).toBe(true);
    expect(existsSync(resolve(letterPagePath))).toBe(true);

    const workspace = read(workspacePath);
    const confirmedPage = read(confirmedPagePath);
    const detailPage = read(detailPagePath);
    const letterPage = read(letterPagePath);

    expect(confirmedPage).toContain("ConfirmedAdmissionsWorkspace");
    expect(confirmedPage).toContain("listAwardingUniversities");
    expect(confirmedPage).toContain("awardingUniversityId");
    expect(workspace).toContain("export function ConfirmedAdmissionsWorkspace");
    expect(workspace).toContain("admission_number");
    expect(workspace).toContain("Ready to confirm");
    expect(workspace).toContain("All Universities");
    expect(workspace).toContain("University Not Set");
    expect(workspace).toContain("CONFIRMATION_UNIVERSITY_UNSET");
    expect(workspace).toContain("Not handed over");
    expect(workspace).toContain("Handed over");
    expect(workspace).toContain("Academic Mapping");
    expect(workspace).toContain("Handover Date");
    expect(workspace).toContain("pre-confirmation");
    expect(workspace).toContain("not Ready for Academics");
    expect(detailPage).toContain("admission_number");
    expect(detailPage).toContain("AdmissionConfirmationDetailWorkspace");
    expect(detailPage).toContain("AdmissionCancellationForm");
    expect(letterPage).toMatch(/letter/i);
  });

  it("wires confirmation into application detail and nav", () => {
    const detail = read(detailPath);
    const nav = read(navPath);
    expect(detail).toContain("ApplicationAdmissionPanel");
    expect(detail).toContain("confirmationPanel");
    expect(nav).toContain('/admissions/confirmed');
    expect(nav).toMatch(/Confirmed/);
  });
});

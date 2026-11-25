import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function resolve(file: string) {
  return path.resolve(process.cwd(), file);
}

const formPath = "src/components/admissions/admission-cancellation-form.tsx";
const panelPath = "src/components/admissions/application-admission-panel.tsx";
const detailPagePath =
  "src/app/(protected)/admissions/confirmed/[confirmationId]/page.tsx";
const detailWorkspacePath =
  "src/components/admissions/admission-confirmation-detail-workspace.tsx";

describe("admissions post-handover cancellation UI", () => {
  it("ships cancellation form with post-handover warning and required fields", () => {
    expect(existsSync(resolve(formPath))).toBe(true);
    const form = read(formPath);
    expect(form).toContain("AdmissionCancellationForm");
    expect(form).toMatch(/already been handed over to Academics/i);
    expect(form).toMatch(/preserve the Student identity and history/i);
    expect(form).toContain("acknowledgeAcademicImpact");
    expect(form).toContain("CLOSE_ACTIVE_ENROLMENT");
    expect(form).toContain("Current enrollment status");
    expect(form).toContain("Cancellation impact");
    expect(form).toContain("name=\"reason\"");
  });

  it("wires cancellation form into confirmed detail and application panel", () => {
    const panel = read(panelPath);
    const detail = read(detailPagePath);
    const workspace = read(detailWorkspacePath);
    expect(panel).toContain("AdmissionCancellationForm");
    expect(panel).toContain("cancellationContext");
    expect(detail).toContain("AdmissionCancellationForm");
    expect(detail).toContain("getAdmissionCancellationContext");
    expect(detail).toContain("AdmissionConfirmationDetailWorkspace");
    // Premium detail workspace owns the operator-facing cancel CTA.
    expect(workspace).toMatch(/Cancel admission/i);
  });
});

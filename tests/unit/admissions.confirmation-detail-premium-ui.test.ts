import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/admission-confirmation-detail-workspace.tsx");
const page = read("src/app/(protected)/admissions/confirmed/[confirmationId]/page.tsx");
const transfer = read("src/components/admissions/admission-transfer-panel.tsx");

describe("admission confirmation premium detail UI", () => {
  it("uses compact summary cards and drawer interactions", () => {
    expect(page).toContain("AdmissionConfirmationDetailWorkspace");
    expect(workspace).toContain("AdmissionsBackButton");
    expect(workspace).toContain("MoreActionsMenu");
    expect(workspace).toContain("View application");
    expect(workspace).toContain("Student profile");
    expect(workspace).toContain("Printable letter");
    expect(workspace).toContain("View full details");
    expect(workspace).toContain("Student handover");
    expect(workspace).toContain("Manage transfer");
    expect(workspace).toContain("View history");
    expect(workspace).toContain("Danger zone");
    expect(workspace).toContain("Cancel admission");
    expect(workspace).toContain("AdmissionsDrawer");
  });

  it("preserves existing handover, transfer and cancellation services in drawers", () => {
    expect(page).toContain("ApplicationStudentHandoverPanel");
    expect(page).toContain("AdmissionTransferPanel");
    expect(page).toContain("AdmissionCancellationForm");
    expect(page).toContain("getAdmissionConfirmation");
    expect(page).toContain("getStudentHandoverReadiness");
    expect(page).toContain("getAdmissionCancellationContext");
    expect(page).not.toContain("cancelAdmissionConfirmationAction(");
  });

  it("explains Not assigned current campus without rewriting campus data", () => {
    expect(workspace).toContain("no operational campus yet");
    expect(transfer).toContain("may remain Not assigned after handover");
    expect(transfer).toContain("does not undo handover");
    expect(page).toContain("getStudentCurrentCampusLabel");
  });

  it("builds a chronological activity timeline from real event sources", () => {
    expect(page).toContain('source: "confirmation"');
    expect(page).toContain('source: "handover"');
    expect(page).toContain('source: "transfer"');
    expect(workspace).toContain("sortedTimeline");
  });
});

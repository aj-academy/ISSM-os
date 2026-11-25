import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { workflowOverlayFromTabId } from "@/components/admissions/application-workflow-overlay";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const detail = read("src/components/admissions/application-detail.tsx");
const moreMenu = read("src/components/admissions/application-detail-more-menu.tsx");
const overlay = read("src/components/admissions/application-workflow-overlay.tsx");
const eligibility = read("src/components/admissions/application-eligibility-panel.tsx");
const stageAdmin = read("src/components/admissions/application-stage-administration-panel.tsx");
const assessmentSummary = read(
  "src/components/admissions/application-assessment-results-summary.tsx",
);

describe("application detail workflow UX", () => {
  it("keeps a single primary next-action control (no header duplicate)", () => {
    expect(detail).toContain('data-primary-next-action="true"');
    expect(detail).toContain("openNextActionWorkflow");
    expect(detail).toContain("ApplicationDetailMoreMenu");
    expect(detail).not.toMatch(/<Link href=\{\`\?tab=\$\{nextAction\.tabId\}\`\}>\{nextAction\.label\}<\/Link>/);
    const primaryMatches = detail.match(/data-primary-next-action="true"/g) ?? [];
    expect(primaryMatches).toHaveLength(1);
  });

  it("opens eligibility in an accessible workflow overlay with identity + duplicate-submit guard", () => {
    expect(detail).toContain("workflowOverlayFromTabId");
    expect(detail).toContain("ApplicationWorkflowOverlay");
    expect(detail).toContain("renderEligibilityPanel({ embedded: true, showIdentity: true })");
    expect(eligibility).toContain("embedded");
    expect(eligibility).toContain("identityLabel");
    expect(eligibility).toContain("busyRef");
    expect(eligibility).toContain("Please wait for the current save to finish.");
    expect(overlay).toContain("AdmissionsModal");
    expect(overlay).toContain('title: "Eligibility review"');
  });

  it("routes documents and assessments through drawers with full-tab fallback", () => {
    expect(workflowOverlayFromTabId("documents")).toBe("documents");
    expect(workflowOverlayFromTabId("assessment")).toBe("assessment");
    expect(workflowOverlayFromTabId("eligibility")).toBe("eligibility");
    expect(workflowOverlayFromTabId("overview")).toBeNull();
    expect(overlay).toContain("Open full");
    expect(overlay).toContain("presentation: \"drawer\"");
    expect(assessmentSummary).toContain("View details");
    expect(detail).toContain('onViewDetails={() => openWorkflowOverlay("assessment")}');
  });

  it("moves Manage Stage into More menu without removing validations", () => {
    expect(moreMenu).toContain("Manage stage");
    expect(detail).toContain('openWorkflowOverlay("manage-stage")');
    expect(detail).toContain("canOpenManageStage");
    expect(stageAdmin).toContain("Manage Admission Stage");
    expect(stageAdmin).toContain("Confirm stage exception");
    expect(stageAdmin).toContain("stageExceptionReasonError");
    expect(stageAdmin).toContain("embedded");
  });

  it("preserves permission-gated secondary actions in More menu", () => {
    expect(moreMenu).toContain("canSendEmail");
    expect(moreMenu).toContain("canWriteCustomEmail");
    expect(moreMenu).toContain("canManageStages");
    expect(moreMenu).toContain("View history");
    expect(moreMenu).toContain("Applicant profile");
    expect(moreMenu).toContain("All applications");
  });
});

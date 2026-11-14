import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const WORKSPACE_FILES = [
  "src/components/placement/company-workspace.tsx",
  "src/components/placement/drive-workspace.tsx",
  "src/components/placement/eligibility-workspace.tsx",
  "src/components/placement/registration-workspace.tsx",
  "src/components/placement/attendance-workspace.tsx",
  "src/components/placement/assessment-workspace.tsx",
  "src/components/placement/selection-stage-workspace.tsx",
] as const;

const STUDENT_FILES = [
  "src/components/placement/student-my-drives-workspace.tsx",
  "src/components/placement/student-my-assessments-workspace.tsx",
  "src/components/placement/student-my-selection-status-workspace.tsx",
] as const;

describe("placement modal/popup UX standard", () => {
  it("provides one Placement-owned accessible modal pattern (native dialog)", () => {
    const modal = read("src/components/placement/placement-modal.tsx");
    expect(modal).toContain("<dialog");
    expect(modal).toContain("showModal()");
    expect(modal).toContain("aria-labelledby");
    expect(modal).toContain("aria-describedby");
    expect(modal).toContain('aria-label="Close"');
    expect(modal).toContain("PlacementModalFooter");
    expect(modal).toContain("PlacementConfirmActionButton");
    expect(modal).toContain("overflow-y-auto scrollbar-hidden");
    expect(modal).toContain("whitespace-normal");
    expect(modal).toContain("[overflow:visible]");
    expect(modal).toContain("[text-overflow:unset]");
    expect(modal).toContain("lg:h-[94dvh]");
    expect(modal).toContain("lg:w-[96vw]");
    expect(modal).toContain("md:h-[96dvh]");
    expect(modal).toContain("md:w-[98vw]");
    expect(modal).toContain("h-[100dvh]");
    expect(modal).toContain("w-[100vw]");
    expect(modal).toContain("max-w-none");
    // Shared UI primitives were not modified/created for this.
    expect(existsSync(path.resolve(process.cwd(), "src/components/ui/dialog.tsx"))).toBe(false);
  });

  it("replaces browser confirm() with the Placement dialog pattern", () => {
    for (const file of WORKSPACE_FILES) {
      expect(read(file), file).not.toContain("window.confirm");
    }
  });

  it("P1 Companies: Add/Edit open the form modal instead of a below-table card", () => {
    const src = read("src/components/placement/company-workspace.tsx");
    expect(src).toContain("CompanyFormModal");
    expect(src).toContain("PlacementModal");
    expect(src).toMatch(/setModal\(\{ mode: "create" \}\)/);
    expect(src).toMatch(/setModal\(\{ mode: "edit", row \}\)/);
    // Pre-filled edit values and preserved actions.
    expect(src).toContain("companyDefaults(row)");
    expect(src).toContain("createPlacementCompanyAction");
    expect(src).toContain("updatePlacementCompanyAction");
    // Deactivate uses a destructive confirmation dialog; no giant form.
    expect(src).toContain("Deactivate company");
    // The old inline mode state that rendered a card below the table is gone.
    expect(src).not.toContain('useState<"list" | "create" | "edit">');
    // The form no longer carries its own submit; modal footer owns Cancel/Save.
    const form = read("src/components/placement/company-form.tsx");
    expect(form).not.toContain("type=\"submit\"");
  });

  it("P2 Drives: Create/Edit use the form modal, cancel requires a reason dialog", () => {
    const src = read("src/components/placement/drive-workspace.tsx");
    expect(src).toContain("DriveFormModal");
    expect(src).toContain("createPlacementDriveAction");
    expect(src).toContain("updateDraftPlacementDriveAction");
    expect(src).toContain("driveDefaults(row, timeZone)");
    // Cancel is a focused destructive dialog with a required reason.
    expect(src).toContain('title="Cancel drive"');
    expect(src).toMatch(/name="reason"\s+required/);
    // Lifecycle transitions stay one-click + confirmation (no giant forms).
    expect(src).toContain("PlacementConfirmActionButton");
    expect(src).toContain(
      "Open this drive for registration? Make sure the candidate list and schedule are ready before continuing.",
    );
    // No inline row-expanding cancel form remains.
    expect(src).not.toContain("w-56 rounded-md");
  });

  it("P3 Eligibility: rule builder stays page-based; snapshot uses confirm dialog", () => {
    const src = read("src/components/placement/eligibility-workspace.tsx");
    // The rule form remains a workspace section, not a modal.
    expect(src).toContain("EligibilityRuleForm");
    expect(src).not.toContain("<PlacementModal");
    expect(src).toContain("PlacementConfirmActionButton");
    expect(src).toContain("Find Students");
    expect(src).toContain("savePlacementEligibilityRuleAction");
  });

  it("P4 Registrations: staff add participants without a second application table", () => {
    const src = read("src/components/placement/registration-workspace.tsx");
    expect(src).not.toContain("PlacementModal");
    expect(src).toContain("CandidatePicker");
    expect(src).toContain('mode="participant"');
  });

  it("P5 Attendance: Mark/Correct use a focused modal with required correction reason", () => {
    const src = read("src/components/placement/attendance-workspace.tsx");
    expect(src).toContain("AttendanceMarkModal");
    expect(src).toContain("Correct attendance");
    expect(src).toMatch(/name="reason"\s+required/);
    expect(src).toContain("markPlacementDriveAttendanceAction");
    // Roster stays a paged shared table; mark/correct stays in the modal.
    expect(src).toContain("IssmDataTable");
    expect(src).toContain('mode="server"');
  });

  it("P6 Assessments: create + result entry/correction are modals; workspace stays page-based", () => {
    const src = read("src/components/placement/assessment-workspace.tsx");
    expect(src).toContain("CreateAssessmentModal");
    expect(src).toContain("ResultEntryModal");
    expect(src).toContain("Correction reason");
    // Coordinator publish restriction preserved.
    expect(src).toContain("Final publication to students requires Placement Head.");
    expect(src).toContain("canPublish");
    // Cancellation is a destructive dialog with reason.
    expect(src).toContain('title="Cancel assessment"');
    // Bulk CSV import remains in the workspace, not a modal.
    expect(src).toContain("CsvImportForm");
    expect(src).toContain("Import results CSV");
  });

  it("P7 Selection: stage create, candidate generation, and decisions are modals; pipeline stays page-based", () => {
    const src = read("src/components/placement/selection-stage-workspace.tsx");
    expect(src).toContain("CreateStageModal");
    expect(src).toContain("GenerateCandidatesModal");
    expect(src).toContain("DecisionModal");
    // GD group edit remains a small existing property inside the decision modal.
    expect(src).toContain("gdGroupCode");
    expect(src).toContain("GROUP_DISCUSSION");
    // Correction reason appears for existing decisions only.
    expect(src).toContain("Required when changing an already recorded decision.");
    // Coordinator publish restriction preserved in the lifecycle select.
    expect(src).toContain('status === "RESULTS_PUBLISHED" && !canPublish');
    // Bulk import stays page-based.
    expect(src).toContain("Bulk import");
    // Company-shortlist manual entry contract preserved.
    expect(src).toContain("ensureCompanyShortlist");
  });

  it("success closes the modal and refreshes via existing revalidation; errors keep it open", () => {
    for (const file of [
      "src/components/placement/company-workspace.tsx",
      "src/components/placement/drive-workspace.tsx",
      "src/components/placement/attendance-workspace.tsx",
      "src/components/placement/assessment-workspace.tsx",
      "src/components/placement/selection-stage-workspace.tsx",
    ] as const) {
      const src = read(file);
      expect(src, file).toMatch(/if \(result\?\.ok\) \{\s*onSuccess\(result\.message\);/);
    }
    const modal = read("src/components/placement/placement-modal.tsx");
    expect(modal).toMatch(/if \(result\?\.ok\) \{\s*onClose\(\);/);
  });

  it("students do not receive staff modals; P1–P7 workspaces stay free of Interview UI", () => {
    for (const file of STUDENT_FILES) {
      const src = read(file);
      expect(src, file).not.toContain("placement-modal");
      expect(src, file).not.toContain("PlacementModal");
    }
    const selection = read(
      "src/components/placement/student-my-selection-status-workspace.tsx",
    );
    expect(selection).toMatch(/interview/i);
    expect(selection).toContain("StageInterviewSection");
    expect(selection).not.toContain("Reschedule");
    expect(selection).not.toContain("useActionState");
    for (const file of [
      "src/components/placement/student-my-drives-workspace.tsx",
      "src/components/placement/student-my-assessments-workspace.tsx",
    ] as const) {
      expect(read(file), file).not.toMatch(/interview/i);
    }
    for (const file of WORKSPACE_FILES) {
      expect(read(file), file).not.toMatch(/interview/i);
    }
  });
});

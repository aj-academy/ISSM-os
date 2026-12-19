import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ADMISSION_MET_TEST_STATUS_LABELS } from "@/lib/admissions/met-tests";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const inactiveMigration = readFileSync(
  path.join(
    migrationsDir,
    "20261030190000_admissions_met_tests_inactive_status.sql",
  ),
  "utf8",
);
const metTestsService = readFileSync(
  path.resolve(process.cwd(), "src/server/services/admissions/met-tests.ts"),
  "utf8",
);
const metRunnerService = readFileSync(
  path.resolve(process.cwd(), "src/server/services/admissions/met-runner.ts"),
  "utf8",
);
const libraryUi = readFileSync(
  path.resolve(process.cwd(), "src/components/admissions/assessment-center-workspace.tsx"),
  "utf8",
);
const libraryMenu = readFileSync(
  path.resolve(process.cwd(), "src/components/admissions/assessment-library-more-menu.tsx"),
  "utf8",
);

describe("assessment library ops", () => {
  it("adds INACTIVE without dropping DRAFT/PUBLISHED/ARCHIVED", () => {
    expect(inactiveMigration).toContain("'DRAFT', 'PUBLISHED', 'INACTIVE', 'ARCHIVED'");
    expect(ADMISSION_MET_TEST_STATUS_LABELS.INACTIVE).toBe("Inactive");
    expect(ADMISSION_MET_TEST_STATUS_LABELS.PUBLISHED).toBe("Active");
  });

  it("enforces deactivate/activate/delete rules server-side", () => {
    expect(metTestsService).toContain("export async function deactivateMetTest");
    expect(metTestsService).toContain('.eq("status", "PUBLISHED")');
    expect(metTestsService).toContain("export async function activateMetTest");
    expect(metTestsService).toContain('.eq("status", "INACTIVE")');
    expect(metTestsService).toContain("export async function deleteMetTestDraft");
    expect(metTestsService).toContain("Only unused drafts can be deleted");
    expect(metTestsService).toContain("already has attempts and cannot be deleted");
  });

  it("remints candidate links only for scheduled attempts on published tests", () => {
    const remint = metRunnerService.slice(
      metRunnerService.indexOf("export async function remintMetAttemptLink"),
      metRunnerService.indexOf("/** Published tests available for \"Send MET\""),
    );
    expect(remint).toContain('attempt.status !== "SCHEDULED"');
    expect(remint).toContain('test.status !== "PUBLISHED"');
    expect(remint).toContain("MET_ATTEMPT_LINK_ISSUED");
    expect(remint).not.toContain("createManualJob");
    expect(remint).not.toContain("sendNow");
  });

  it("exposes library confirmations and copy-link controls in the UI", () => {
    expect(libraryUi).toContain("Copy Link");
    expect(libraryUi).toContain("copyMetAttemptLinkAction");
    expect(libraryUi).toContain("AssessmentLibraryMoreMenu");
    expect(libraryUi).toContain("IssmDataTable");
    expect(libraryUi).toContain("admissions-assessment-library");
    expect(libraryUi).toContain("AssignedAttemptsPanel");
    expect(libraryUi).toContain("ResultsAttemptsPanel");
    expect(libraryUi).toContain("View Result");
    expect(libraryMenu).toContain("MoreHorizontal");
    expect(libraryMenu).toContain("About");
    expect(libraryMenu).toContain("Deactivate");
    expect(libraryMenu).toContain("Activate");
    expect(libraryMenu).toContain("Duplicate");
    expect(libraryMenu).toContain("Archive");
    expect(libraryMenu).toContain("Delete");
    expect(libraryMenu).toContain("Assign");
  });

  it("keeps migration version unique", () => {
    const versions = readdirSync(migrationsDir)
      .filter((name) => name.endsWith(".sql"))
      .map((name) => name.slice(0, 14));
    expect(versions.filter((version) => version === "20261030190000")).toEqual([
      "20261030190000",
    ]);
  });
});

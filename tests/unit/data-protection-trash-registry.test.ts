import { describe, expect, it } from "vitest";
import {
  RECOVERABLE_TRASH_ENTITY_TYPES,
  TRASH_COVERAGE_CATALOG,
  informationalCoverageEntries,
  isCentralizedTrashModuleFilter,
  isRecoverableTrashEntityType,
  isTrashEntityType,
  recoverableCoverageEntries,
  trashCoverageStatusLabel,
  trashEntityTypeLabel,
  trashModuleLabel,
} from "@/lib/data-protection/trash-registry";

describe("centralized trash registry", () => {
  it("allowlists only Admissions leads as recoverable", () => {
    expect(RECOVERABLE_TRASH_ENTITY_TYPES).toEqual(["ADMISSIONS_LEAD"]);
    expect(isRecoverableTrashEntityType("ADMISSIONS_LEAD")).toBe(true);
    expect(isRecoverableTrashEntityType("ACADEMIC_DOCUMENT")).toBe(false);
    expect(isRecoverableTrashEntityType("STUDENT_PROFILE")).toBe(false);
    expect(isTrashEntityType("ADMISSIONS_LEAD")).toBe(true);
    expect(isTrashEntityType("PLACEMENT_DRIVE")).toBe(false);
  });

  it("documents coverage without inventing restore handlers for unsupported types", () => {
    const recoverable = recoverableCoverageEntries();
    expect(recoverable.map((row) => row.entityType)).toEqual([
      "ADMISSIONS_LEAD",
      "ADMISSIONS_APPLICATION_DOCUMENT",
    ]);
    expect(recoverable.every((row) => row.restoreImplemented)).toBe(true);
    expect(recoverable.every((row) => row.campusSupported === false)).toBe(true);
    // Document recovery is a separate Phase 4 surface, not a trash-list adapter.
    expect(isTrashEntityType("ADMISSIONS_APPLICATION_DOCUMENT")).toBe(false);

    const informational = informationalCoverageEntries();
    expect(informational.length).toBeGreaterThan(5);
    expect(informational.every((row) => row.restoreImplemented === false)).toBe(true);
    expect(TRASH_COVERAGE_CATALOG.some((row) => row.entityType === "MARKS")).toBe(true);
    expect(TRASH_COVERAGE_CATALOG.some((row) => row.entityType === "FEES")).toBe(true);
    expect(TRASH_COVERAGE_CATALOG.some((row) => row.status === "PROTECTED")).toBe(true);
  });

  it("accepts only supported module filters for actionable list queries", () => {
    expect(isCentralizedTrashModuleFilter("ALL")).toBe(true);
    expect(isCentralizedTrashModuleFilter("ADMISSIONS")).toBe(true);
    expect(isCentralizedTrashModuleFilter("ACADEMICS")).toBe(false);
    expect(isCentralizedTrashModuleFilter("PLACEMENTS")).toBe(false);
    expect(trashModuleLabel("ADMISSIONS")).toBe("Admissions");
    expect(trashEntityTypeLabel("ADMISSIONS_LEAD")).toBe("Admissions leads");
    expect(trashCoverageStatusLabel("UNSUPPORTED")).toBe("Not supported yet");
  });
});

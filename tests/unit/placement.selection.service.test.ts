import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement selection service contracts", () => {
  it("requires placement operator session before stage mutations", () => {
    const service = read("src/server/services/placement/selection-stages.ts");
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("assertCanManagePlacementSelectionStages");
    expect(service).toContain("create_placement_selection_stage");
    expect(service).toContain("transition_placement_selection_stage");
  });

  it("passes RPC params using p_ prefix for stage and decision ops", () => {
    const service = read("src/server/services/placement/selection-stages.ts");
    expect(service).toContain("p_drive_id");
    expect(service).toContain("p_stage_type");
    expect(service).toContain("p_sequence_no");
    expect(service).toContain("p_expected_status");
    expect(service).toContain("p_next_status");
    expect(service).toContain("p_student_id");
    expect(service).toContain("p_decision");
    expect(service).toContain("p_ensure_company_shortlist");
  });

  it("supports candidate sources including Phase 6 and previous stage", () => {
    const service = read("src/server/services/placement/selection-stages.ts");
    const migration = read("supabase/migrations/20260918160000_placement_selection_stages.sql");
    expect(migration).toContain("'REGISTERED'");
    expect(migration).toContain("'PRESENT'");
    expect(migration).toContain("'ASSESSMENT_QUALIFIED'");
    expect(migration).toContain("'PREVIOUS_STAGE'");
    expect(migration).toContain("'COMPANY_SHORTLIST'");
    expect(service).toContain("generate_placement_selection_candidates");
    expect(service).toContain("sourceRefId");
  });

  it("bulk import returns imported/failed/errors summary", () => {
    const service = read("src/server/services/placement/selection-stages.ts");
    expect(service).toContain("SelectionDecisionImportSummary");
    expect(service).toContain("imported");
    expect(service).toContain("failed");
    expect(service).toContain("errors");
    expect(service).toContain("parseCsv");
    expect(service).toContain("Duplicate student in import");
  });

  it("student list hides draft decisions until published", () => {
    const service = read("src/server/services/placement/selection-stages.ts");
    expect(service).toContain("listStudentOwnPlacementSelectionStatus");
    expect(service).toContain("decision: published ?");
    expect(service).toContain('status === "DRAFT" || status === "CANCELLED"');
  });

  it("maps publish forbid and correction reason errors", () => {
    const service = read("src/server/services/placement/selection-stages.ts");
    expect(service).toContain("PLACEMENT_SELECTION_FORBIDDEN_PUBLISH");
    expect(service).toContain("PLACEMENT_SELECTION_CORRECTION_REASON_REQUIRED");
    expect(service).toContain("PLACEMENT_SELECTION_SEQUENCE_CONFLICT");
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/final-selection.ts");
const migration = read("supabase/migrations/20260922120000_placement_final_selection.sql");
const nav = read("src/lib/placement/drive-workspace-nav.ts");
const actions = read("src/server/actions/placement.ts");

describe("placement final selection service contracts", () => {
  it("requires a placement operator session before mutations", () => {
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("assertCanManagePlacementFinalSelection");
    expect(service).toContain("create_or_get_placement_final_selection");
    expect(service).toContain("upsert_placement_final_selection_result");
    expect(service).toContain("transition_placement_final_selection");
    expect(service).toContain("correct_placement_final_selection_result");
  });

  it("passes RPC params using p_ prefix and never trusts client lineage ids", () => {
    expect(service).toContain("p_drive_id");
    expect(service).toContain("p_final_selection_id");
    expect(service).toContain("p_student_id");
    expect(service).toContain("p_expected_status");
    expect(service).toContain("p_next_status");
    expect(service).toContain("p_result_id");
    expect(service).not.toContain("p_institution_id");
    expect(service).not.toContain("p_actor_user_id");
    expect(service).not.toContain("p_source_candidate_id");
    expect(service).not.toContain("p_source_stage_id");
  });

  it("exposes student-safe reader and no student write RPCs", () => {
    expect(service).toContain("listStudentOwnPlacementFinalSelection");
    expect(service).toContain('requireRole(["STUDENT"])');
    expect(service).toContain("assertCanViewOwnPlacementFinalSelection");
    expect(service).toContain("list_own_placement_final_selection");
    expect(service).not.toMatch(
      /requireRole\(\["STUDENT"\]\)[\s\S]{0,500}supabase\.rpc\("upsert_placement_final_selection/,
    );
  });

  it("gates publish and correction with Head authz helpers", () => {
    expect(service).toContain("assertCanPublishPlacementFinalSelection");
    expect(service).toContain("assertCanCorrectPlacementFinalSelection");
  });

  it("does not auto-write P7 decisions, consume P8 recommendations, or complete drives", () => {
    expect(service).not.toContain("upsert_placement_selection_decision");
    expect(service).not.toContain("transition_placement_selection_stage");
    expect(service).not.toContain("RECOMMEND_PROGRESS");
    expect(service).not.toContain("completePlacementDrive");
    expect(migration).not.toMatch(/update public\.placement_drives/i);
  });

  it("adds Final Selection workspace tab for Phase 9 staff UI", () => {
    expect(nav).toContain('key: "interviews"');
    expect(nav).toContain('key: "final-selection"');
    expect(nav).toContain('label: "Final Selection"');
  });

  it("wires server actions for the Final Selection workspace", () => {
    expect(actions).toContain("createOrGetPlacementFinalSelectionAction");
    expect(actions).toContain("transitionPlacementFinalSelectionAction");
    expect(actions).toContain("upsertPlacementFinalSelectionResultAction");
    expect(actions).toContain("correctPlacementFinalSelectionResultAction");
    expect(actions).toContain('placementDriveChildPaths(driveId, "final-selection")');
  });

  it("loads staff human identifiers via narrow RPC not student_profiles nest", () => {
    expect(service).toContain("list_placement_final_selection_result_identifiers");
    expect(service).toContain("list_placement_final_selection_pool");
    expect(service).not.toContain(
      "student_profiles!placement_final_selection_results_student_id_fkey",
    );
  });
});

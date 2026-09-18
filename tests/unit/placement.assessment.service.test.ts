import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/assessments.ts");
const actions = read("src/server/actions/placement.ts");
const workspace = read("src/components/placement/assessment-workspace.tsx");
const studentPage = read("src/app/(protected)/placements/my-assessments/page.tsx");
const staffPage = read("src/app/(protected)/placements/drives/[driveId]/assessments/page.tsx");

describe("placement assessment service contracts", () => {
  it("uses placement operator session auth and rejects service-role shortcuts", () => {
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("assertCanManagePlacementAssessments");
    expect(service).toContain("assertCanManagePlacementAssessmentResults");
    expect(service).toContain("assertCanPublishPlacementAssessmentResults");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("calls assessment RPCs without browser-controlled actor or institution", () => {
    expect(service).toContain('rpc("create_placement_assessment"');
    expect(service).toContain('rpc("update_placement_assessment_draft"');
    expect(service).toContain('rpc("transition_placement_assessment"');
    expect(service).toContain('rpc("generate_placement_assessment_participants"');
    expect(service).toContain('rpc("upsert_placement_assessment_result"');
    expect(service).toContain("p_assessment_id:");
    expect(service).toContain("p_student_id:");
    expect(service).toContain("p_expected_status:");
    expect(service).toContain("p_next_status:");
    expect(service).not.toContain("p_institution_id");
    expect(service).not.toContain("p_actor_user_id");
    expect(actions).toContain("createPlacementAssessmentAction");
    expect(actions).toContain("transitionPlacementAssessmentAction");
    expect(actions).toContain("bulkImportPlacementAssessmentResultsAction");
  });

  it("supports participant generation sources and CSV bulk import summary", () => {
    expect(service).toContain("generatePlacementAssessmentParticipants");
    expect(service).toContain("bulkImportPlacementAssessmentResults");
    expect(service).toContain("parseCsv");
    expect(service).toContain("register_number");
    expect(service).toContain("imported");
    expect(service).toContain("failed");
    expect(service).toContain("p_source: parsed.data.source");
    expect(actions).toContain("generatePlacementAssessmentParticipantsAction");
  });

  it("lists student own assessments without exposing draft result values in the service query path", () => {
    expect(service).toContain("listStudentOwnPlacementAssessments");
    expect(service).toContain('requireRole(["STUDENT"])');
    expect(service).toContain("placement_assessment_participants");
    expect(service).toContain('neq("placement_assessments.status", "DRAFT")');
    expect(service).toContain("RESULTS_PUBLISHED");
    expect(studentPage).toContain("listStudentOwnPlacementAssessments");
    expect(studentPage).toContain('guardModuleRoleRoute("PLACEMENTS", ["STUDENT"])');
  });

  it("gates publish UI and service to placements admin", () => {
    expect(staffPage).toContain("canPublishPlacementAssessmentResults");
    expect(staffPage).toContain("canPublish={canPublish}");
    expect(workspace).toContain("canPublish");
    expect(workspace).toContain("RESULTS_PUBLISHED");
    expect(service).toContain('nextStatus === "RESULTS_PUBLISHED"');
    expect(service).toContain("assertCanPublishPlacementAssessmentResults");
  });

  it("maps assessment domain errors safely", () => {
    expect(service).toContain("PLACEMENT_ASSESSMENT_FORBIDDEN");
    expect(service).toContain("PLACEMENT_ASSESSMENT_FORBIDDEN_PUBLISH");
    expect(service).toContain("PLACEMENT_ASSESSMENT_CONFLICT");
    expect(service).toContain("PLACEMENT_ASSESSMENT_INVALID_TRANSITION");
    expect(service).toContain("PLACEMENT_ASSESSMENT_DRAFT_ONLY");
  });
});

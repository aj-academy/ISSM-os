import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/joinings.ts");
const actions = read("src/server/actions/placement.ts");

describe("placement joinings service contracts", () => {
  it("uses placement operator session auth and rejects service-role shortcuts", () => {
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("requireJoiningManager");
    expect(service).toContain("assertCanManagePlacementJoining");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("calls joining RPCs with correct p_ params without browser-controlled actor or institution", () => {
    expect(service).toContain('rpc("create_placement_joining"');
    expect(service).toContain('rpc("update_placement_joining_awaiting"');
    expect(service).toContain('rpc("finalize_placement_joining_joined"');
    expect(service).toContain('rpc("finalize_placement_joining_not_joined"');
    expect(service).toContain('rpc("correct_placement_joining"');
    expect(service).toContain('rpc("list_placement_joinings_for_drive"');
    expect(service).toContain('rpc("list_own_placement_joinings"');
    expect(service).toContain("p_offer_id:");
    expect(service).toContain("p_joining_id:");
    expect(service).toContain("p_drive_id:");
    expect(service).not.toContain("p_institution_id:");
    expect(service).not.toContain("p_actor_user_id:");
  });

  it("student reader uses requireRole STUDENT and assertCanViewOwnPlacementJoining", () => {
    expect(service).toContain('requireRole(["STUDENT"])');
    expect(service).toContain("assertCanViewOwnPlacementJoining");
    expect(service).toContain("listStudentOwnPlacementJoinings");
  });

  it("finalize and correct assert admin-level authz in service", () => {
    expect(service).toContain("assertCanFinalizePlacementJoining");
    expect(service).toContain("assertCanCorrectPlacementJoining");
  });

  it("maps joining RPC errors to typed AppError codes", () => {
    expect(service).toContain("PLACEMENT_JOINING_FORBIDDEN");
    expect(service).toContain("PLACEMENT_JOINING_FORBIDDEN_FINALIZE");
    expect(service).toContain("PLACEMENT_JOINING_FORBIDDEN_CORRECT");
    expect(service).toContain("PLACEMENT_JOINING_NOT_FOUND");
    expect(service).toContain("PLACEMENT_JOINING_OFFER_NOT_FOUND");
    expect(service).toContain("PLACEMENT_JOINING_OFFER_NOT_ACCEPTED");
    expect(service).toContain("PLACEMENT_JOINING_DUPLICATE");
    expect(service).toContain("PLACEMENT_JOINING_NOT_AWAITING");
    expect(service).toContain("PLACEMENT_JOINING_NOT_FINALIZED");
    expect(service).toContain("PLACEMENT_JOINING_DATE_REQUIRED");
    expect(service).toContain("PLACEMENT_JOINING_REASON_REQUIRED");
    expect(service).toContain("PLACEMENT_JOINING_REASON_TEXT_REQUIRED");
    expect(service).toContain("PLACEMENT_JOINING_CORRECTION_REASON_REQUIRED");
  });

  it("all joining actions are wired in the actions file", () => {
    expect(actions).toContain("createPlacementJoiningAction");
    expect(actions).toContain("updatePlacementJoiningAwaitingAction");
    expect(actions).toContain("finalizePlacementJoiningJoinedAction");
    expect(actions).toContain("finalizePlacementJoiningNotJoinedAction");
    expect(actions).toContain("correctPlacementJoiningAction");
  });

  it("actions use joiningPaths for revalidation", () => {
    expect(actions).toContain("joiningPaths");
    expect(actions).toContain('"joining"');
  });

  it("correct RPC passes all nine parameters", () => {
    const correctIdx = service.indexOf('rpc("correct_placement_joining"');
    expect(correctIdx).toBeGreaterThan(-1);
    const correctBlock = service.slice(correctIdx, correctIdx + 500);
    expect(correctBlock).toContain("p_joining_id:");
    expect(correctBlock).toContain("p_status:");
    expect(correctBlock).toContain("p_actual_joining_date:");
    expect(correctBlock).toContain("p_employee_id:");
    expect(correctBlock).toContain("p_joining_reference:");
    expect(correctBlock).toContain("p_remarks:");
    expect(correctBlock).toContain("p_not_joined_reason:");
    expect(correctBlock).toContain("p_not_joined_reason_text:");
    expect(correctBlock).toContain("p_reason:");
  });
});

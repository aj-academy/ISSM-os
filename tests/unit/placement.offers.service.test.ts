import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/placement/offers.ts");
const actions = read("src/server/actions/placement.ts");
const nav = read("src/lib/placement/drive-workspace-nav.ts");

describe("placement offers service contracts", () => {
  it("uses placement operator session auth and rejects service-role shortcuts", () => {
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("requireOfferManager");
    expect(service).toContain("assertCanManagePlacementOffer");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("calls offer RPCs with correct p_ params without browser-controlled actor or institution", () => {
    expect(service).toContain('rpc("create_placement_offer"');
    expect(service).toContain('rpc("update_placement_offer_draft"');
    expect(service).toContain('rpc("transition_placement_offer"');
    expect(service).toContain('rpc("correct_placement_offer"');
    expect(service).toContain('rpc("accept_own_placement_offer"');
    expect(service).toContain('rpc("decline_own_placement_offer"');
    expect(service).toContain('rpc("expire_placement_offer_if_due"');
    expect(service).toContain('rpc("list_placement_offers_for_drive"');
    expect(service).toContain('rpc("list_own_placement_offers"');
    expect(service).toContain('rpc("list_placement_offer_identifiers"');
    // Required p_ params
    expect(service).toContain("p_final_selection_result_id:");
    expect(service).toContain("p_offer_id:");
    expect(service).toContain("p_expected_status:");
    expect(service).toContain("p_next_status:");
    expect(service).toContain("p_drive_id:");
    // Must not pass dangerous browser-controlled params
    expect(service).not.toContain("p_institution_id:");
    expect(service).not.toContain("p_actor_user_id:");
  });

  it("accept RPC does not pass p_student_id to the database", () => {
    // Find the accept RPC call block
    const acceptIdx = service.indexOf('rpc("accept_own_placement_offer"');
    expect(acceptIdx).toBeGreaterThan(-1);
    const acceptBlock = service.slice(acceptIdx, acceptIdx + 200);
    expect(acceptBlock).not.toContain("p_student_id");
  });

  it("decline RPC passes only p_offer_id, p_decline_reason_code, p_decline_reason_text", () => {
    const declineIdx = service.indexOf('rpc("decline_own_placement_offer"');
    expect(declineIdx).toBeGreaterThan(-1);
    const declineBlock = service.slice(declineIdx, declineIdx + 300);
    expect(declineBlock).toContain("p_offer_id:");
    expect(declineBlock).toContain("p_decline_reason_code:");
    expect(declineBlock).toContain("p_decline_reason_text:");
    expect(declineBlock).not.toContain("p_student_id");
    expect(declineBlock).not.toContain("p_institution_id");
  });

  it("student reader uses requireRole STUDENT and assertCanDecide", () => {
    expect(service).toContain('requireRole(["STUDENT"])');
    expect(service).toContain("assertCanDecideOwnPlacementOffer");
    expect(service).toContain("listStudentOwnPlacementOffers");
  });

  it("publish and withdraw transitions assert admin-level authz in service", () => {
    expect(service).toContain('nextStatus === "PUBLISHED"');
    expect(service).toContain("assertCanPublishPlacementOffer");
    expect(service).toContain('nextStatus === "WITHDRAWN"');
    expect(service).toContain("assertCanWithdrawPlacementOffer");
    expect(service).toContain("assertCanCorrectPlacementOffer");
  });

  it("maps offer RPC errors to typed AppError codes", () => {
    expect(service).toContain("PLACEMENT_OFFER_FORBIDDEN");
    expect(service).toContain("PLACEMENT_OFFER_FORBIDDEN_TRANSITION");
    expect(service).toContain("PLACEMENT_OFFER_FORBIDDEN_CORRECT");
    expect(service).toContain("PLACEMENT_OFFER_NOT_FOUND");
    expect(service).toContain("PLACEMENT_OFFER_CONFLICT");
    expect(service).toContain("PLACEMENT_OFFER_INVALID_TRANSITION");
    expect(service).toContain("PLACEMENT_OFFER_DUPLICATE");
    expect(service).toContain("PLACEMENT_OFFER_JOINING_EXISTS");
    expect(service).toContain("PLACEMENT_OFFER_DEADLINE_PASSED");
  });

  it("coerces numeric compensation fields from string to number", () => {
    expect(service).toContain("coerceNumber");
    expect(service).toContain("annual_ctc: coerceNumber");
    expect(service).toContain("fixed_compensation: coerceNumber");
    expect(service).toContain("variable_compensation: coerceNumber");
    expect(service).toContain("stipend: coerceNumber");
  });

  it("all offer actions are wired in the actions file", () => {
    expect(actions).toContain("createPlacementOfferAction");
    expect(actions).toContain("updatePlacementOfferDraftAction");
    expect(actions).toContain("transitionPlacementOfferAction");
    expect(actions).toContain("correctPlacementOfferAction");
    expect(actions).toContain("acceptOwnPlacementOfferAction");
    expect(actions).toContain("declineOwnPlacementOfferAction");
  });

  it("drive-workspace-nav contains the Offers tab for Phase 10 staff UI", () => {
    expect(nav).toContain('"offers"');
    expect(nav).toMatch(/key:\s*["']offers["']/);
    expect(nav).toMatch(/segment:\s*["']offers["']/);
  });

  it("student accept/decline actions revalidate My Offers", () => {
    const actions2 = read("src/server/actions/placement.ts");
    expect(actions2).toContain("PLACEMENTS_MY_OFFERS");
    expect(actions2).toContain("acceptOwnPlacementOfferAction");
    expect(actions2).toContain("declineOwnPlacementOfferAction");
  });
});

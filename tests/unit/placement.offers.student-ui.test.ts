import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { placementsStudentNavLinks } from "@/lib/navigation/module-links";
import { PLACEMENTS_MY_OFFERS } from "@/lib/placement/paths";
import {
  PLACEMENT_OFFER_DECLINE_REASON_CODES,
  PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS,
} from "@/types/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const pagePath = "src/app/(protected)/placements/my-offers/page.tsx";
const workspacePath = "src/components/placement/student-my-offers-workspace.tsx";
const actions = read("src/server/actions/placement.ts");
const service = read("src/server/services/placement/offers.ts");
const paths = read("src/lib/placement/paths.ts");
const journey = read("src/components/placement/student-journey.tsx");
const staffWorkspace = read("src/components/placement/offers-workspace.tsx");

describe("placement student My Offers UI (Phase 10 Step 3)", () => {
  it("adds My Offers sidebar item and student route", () => {
    expect(PLACEMENTS_MY_OFFERS).toBe("/placements/my-offers");
    expect(paths).toContain('PLACEMENTS_MY_OFFERS = "/placements/my-offers"');
    expect(placementsStudentNavLinks.some((l) => l.key === "my-offers")).toBe(true);
    expect(placementsStudentNavLinks.find((l) => l.key === "my-offers")?.href).toBe(
      "/placements/my-offers",
    );
    expect(journey).toContain('key: "my-offers"');
    expect(journey).toContain("PLACEMENTS_MY_OFFERS");
    expect(existsSync(path.resolve(process.cwd(), pagePath))).toBe(true);
    expect(existsSync(path.resolve(process.cwd(), workspacePath))).toBe(true);
  });

  it("does not add Offers to staff sidebars", () => {
    const moduleLinks = read("src/lib/navigation/module-links.ts");
    expect(moduleLinks).toContain("placementsStudentNavLinks");
    expect(moduleLinks).toMatch(/PLACEMENTS_MY_OFFERS/);
    const adminBlock = moduleLinks.slice(
      moduleLinks.indexOf("placementsAdminNavLinks"),
      moduleLinks.indexOf("placementsCoordinatorNavLinks"),
    );
    const coordinatorBlock = moduleLinks.slice(
      moduleLinks.indexOf("placementsCoordinatorNavLinks"),
      moduleLinks.indexOf("placementsStudentNavLinks"),
    );
    expect(adminBlock).toContain("Offers & Joining");
    expect(coordinatorBlock).toContain("Offers & Joining");
    expect(adminBlock).not.toMatch(/Offer Letter/i);
  });

  it("protects route for STUDENT and uses student-safe own-offer read", () => {
    const page = read(pagePath);
    expect(page).toContain('guardModuleRoleRoute("PLACEMENTS", ["STUDENT"])');
    expect(page).not.toContain("MODULE_ADMIN");
    expect(page).not.toContain("PLACEMENT_COORDINATOR");
    expect(page).toContain("listStudentOwnPlacementOffers");
    expect(page).not.toContain('sidebarCurrent="my-offers"');
    expect(page).not.toContain("DashboardShell");
    expect(page).toContain("StudentMyOffersWorkspace");
    expect(service).toContain("listStudentOwnPlacementOffers");
    expect(service).toContain('requireRole(["STUDENT"])');
    expect(service).toContain("assertCanDecideOwnPlacementOffer");
  });

  it("never accepts client student_id for own reads or decisions", () => {
    const page = read(pagePath);
    const workspace = read(workspacePath);
    expect(page).not.toContain("student_id");
    expect(page).not.toContain("studentId");
    expect(workspace).not.toContain('name="studentId"');
    expect(workspace).not.toContain('name="student_id"');
    expect(workspace).toContain('formData.set("offerId", offer.id)');
    expect(workspace).toContain('name="offerId"');
    const acceptIdx = actions.indexOf("acceptOwnPlacementOfferAction");
    const acceptBlock = actions.slice(acceptIdx, acceptIdx + 350);
    expect(acceptBlock).toContain("offerId");
    expect(acceptBlock).not.toContain("student_id");
    expect(acceptBlock).not.toContain("studentId");
  });

  it("hides staff preparation statuses and does not reverse terminal decisions", () => {
    const workspace = read(workspacePath);
    expect(workspace).not.toContain("DRAFT");
    expect(workspace).not.toContain("READY_TO_PUBLISH");
    expect(workspace).toContain('offer.status === "PUBLISHED"');
    expect(workspace).toContain("Accept Offer");
    expect(workspace).toContain("Decline Offer");
    expect(workspace).not.toContain("Reverse");
    expect(workspace).not.toContain("Undo");
    expect(workspace).not.toContain("Withdraw offer");
    expect(workspace).not.toContain("Publish offer");
  });

  it("supports multiple independent offers with company/role/location/employment display", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("rows.map");
    expect(workspace).toContain("company_name");
    expect(workspace).toContain("offered_role");
    expect(workspace).toContain("offered_location");
    expect(workspace).toContain("drive_title");
    expect(workspace).toContain("PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS");
    expect(workspace).toContain("StudentJourneyNav");
    expect(PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS.FULL_TIME).toBe("Full time");
    expect(PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS.INTERNSHIP_WITH_PPO).toBe(
      "Internship with PPO",
    );
  });

  it("renders compensation without inventing ₹0 and shows dates/reference", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("formatMoney");
    expect(workspace).toContain("if (value == null || !Number.isFinite(value)) return null");
    expect(workspace).not.toContain("₹0");
    expect(workspace).toContain("Annual CTC");
    expect(workspace).toContain("Stipend");
    expect(workspace).toContain("acceptance_deadline");
    expect(workspace).toContain("expected_joining_date");
    expect(workspace).toContain("offer_letter_reference");
    expect(workspace).toContain("PlacementOfferStatusBadge");
  });

  it("gates actions to PUBLISHED only; terminal statuses have no Accept/Decline", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("const actionable = offer.status === \"PUBLISHED\"");
    expect(workspace).toContain("{actionable ? (");
    expect(workspace).toContain("Accept this offer?");
    expect(workspace).toContain("Decline this offer?");
    expect(workspace).toContain("expired because the acceptance deadline passed");
    expect(workspace).toContain("DECLINED");
    expect(workspace).toContain("WITHDRAWN");
    expect(workspace).toContain("EXPIRED");
    expect(workspace).toContain("ACCEPTED");
  });

  it("wires Accept/Decline to student-safe actions with decline reasons and OTHER text", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("acceptOwnPlacementOfferAction");
    expect(workspace).toContain("declineOwnPlacementOfferAction");
    expect(workspace).toContain("StudentConfirmDialog");
    expect(workspace).toContain("PLACEMENT_OFFER_DECLINE_REASON_CODES");
    expect(PLACEMENT_OFFER_DECLINE_REASON_CODES).toEqual([
      "ACCEPTED_ANOTHER_OFFER",
      "COMPENSATION",
      "LOCATION",
      "ROLE_MISMATCH",
      "HIGHER_STUDIES",
      "PERSONAL_REASON",
      "OTHER",
    ]);
    expect(actions).toContain("PLACEMENTS_MY_OFFERS");
    expect(actions).toContain("acceptOwnPlacementOfferAction");
    expect(actions).toContain("declineOwnPlacementOfferAction");
  });

  it("provides empty/loading/error states and student visual primitives", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("No offers available yet.");
    expect(workspace).toContain("Database is not configured");
    expect(workspace).toContain("Unable to load offers");
    expect(workspace).toContain("StudentPaletteScope");
    expect(workspace).toContain("StudentSurface");
    expect(workspace).toContain('current="my-offers"');
    expect(workspace).toContain("disabled={pending}");
  });

  it("does not invent Phase 11 mutations or leak staff/audit fields", () => {
    const workspace = read(workspacePath);
    expect(workspace).not.toContain("Joining Confirmed");
    expect(workspace).not.toContain("joining confirmation");
    expect(workspace).not.toContain("Mark Joined");
    expect(workspace).not.toContain("Mark Not Joined");
    expect(workspace).not.toContain("createPlacementJoining");
    expect(workspace).not.toContain("staff_remarks");
    expect(workspace).not.toContain("correction_reason");
    expect(workspace).not.toContain("corrected_by");
    expect(workspace).not.toContain("published_by");
    expect(workspace).not.toContain("withdrawn_by");
    expect(workspace).not.toContain("created_by");
    expect(workspace).not.toContain("finalized_by");
    expect(staffWorkspace).not.toContain("listStudentOwnPlacementOffers");
  });
});

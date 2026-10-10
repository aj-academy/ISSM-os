import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { placementsStudentNavLinks } from "@/lib/navigation/module-links";
import { PLACEMENTS_MY_OFFERS } from "@/lib/placement/paths";
import {
  PLACEMENT_JOINING_STATUS_LABELS,
  PLACEMENT_NOT_JOINED_REASON_LABELS,
  PLACEMENT_NOT_JOINED_REASONS,
} from "@/types/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const pagePath = "src/app/(protected)/placements/my-offers/page.tsx";
const workspacePath = "src/components/placement/student-my-offers-workspace.tsx";
const staffJoiningPage =
  "src/app/(protected)/placements/drives/[driveId]/joining/page.tsx";
const staffJoiningWorkspace = "src/components/placement/joinings-workspace.tsx";
const migration = read("supabase/migrations/20260926140000_placement_joinings.sql");

describe("placement student My Offers joining integration (Phase 11 Step 4)", () => {
  it("keeps My Offers navigation and does not add My Joinings route or sidebar", () => {
    expect(PLACEMENTS_MY_OFFERS).toBe("/placements/my-offers");
    expect(placementsStudentNavLinks.some((l) => l.key === "my-offers")).toBe(true);
    expect(placementsStudentNavLinks.some((l) => /joining/i.test(l.key))).toBe(false);
    expect(placementsStudentNavLinks.some((l) => /joining/i.test(l.label))).toBe(false);
    expect(
      existsSync(path.resolve(process.cwd(), "src/app/(protected)/placements/my-joinings")),
    ).toBe(false);
    expect(existsSync(path.resolve(process.cwd(), pagePath))).toBe(true);
  });

  it("loads student-safe own joinings server-side without client student_id", () => {
    const page = read(pagePath);
    const workspace = read(workspacePath);
    expect(page).toContain("listStudentOwnPlacementJoinings");
    expect(page).toContain("listStudentOwnPlacementOffers");
    expect(page).toContain('guardModuleRoleRoute("PLACEMENTS", ["STUDENT"])');
    expect(page).not.toContain("student_id");
    expect(page).not.toContain("studentId");
    expect(workspace).not.toContain('name="studentId"');
    expect(workspace).not.toContain('name="student_id"');
  });

  it("shows neutral awaiting process when ACCEPTED has no P11 record", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Awaiting Joining Process");
    expect(workspace).toContain('offer.status !== "ACCEPTED"');
    expect(workspace).toContain("OfferJoiningSection");
    expect(workspace).toContain("Expected joining date");
  });

  it("displays AWAITING_JOINING without actual date or student mutations", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain('joining.status === "AWAITING_JOINING"');
    expect(workspace).toContain('<PlacementJoiningStatusBadge status="AWAITING_JOINING" />');
    expect(workspace).not.toContain("Mark Joined");
    expect(workspace).not.toContain("createPlacementJoiningAction");
    expect(workspace).not.toContain("finalizePlacementJoiningJoinedAction");
    expect(workspace).not.toContain("correctPlacementJoiningAction");
  });

  it("displays JOINED with actual date while offer remains Accepted", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain('joining.status === "JOINED"');
    expect(workspace).toContain('<PlacementJoiningStatusBadge status="JOINED" />');
    expect(workspace).toContain("Actual joining date");
    expect(workspace).toContain("Expected joining date");
    expect(workspace).toContain("PlacementOfferStatusBadge");
    expect(workspace).toContain("employee_id");
    expect(workspace).toContain("joining_reference");
    expect(PLACEMENT_JOINING_STATUS_LABELS.JOINED).toBe("Joined");
  });

  it("displays NOT_JOINED with human-readable reason and OTHER explanation", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain('joining.status === "NOT_JOINED"');
    expect(workspace).toContain('<PlacementJoiningStatusBadge status="NOT_JOINED" />');
    expect(workspace).toContain("PLACEMENT_NOT_JOINED_REASON_LABELS");
    expect(workspace).toContain('not_joined_reason === "OTHER"');
    expect(workspace).toContain("not_joined_reason_text");
    expect(PLACEMENT_NOT_JOINED_REASONS).toContain("OTHER");
    expect(PLACEMENT_NOT_JOINED_REASON_LABELS.DID_NOT_REPORT).toBe("Did not report");
  });

  it("keeps student My Offers view-only for decisions and blocks joining mutations", () => {
    const workspace = read(workspacePath);
    expect(workspace).not.toContain("Accept Offer");
    expect(workspace).not.toContain("Decline Offer");
    expect(workspace).not.toContain("acceptOwnPlacementOfferAction");
    expect(workspace).not.toContain("Reverse");
    expect(workspace).not.toContain("Undo");
    expect(workspace).not.toContain("Accept Joining");
    expect(workspace).not.toContain("Confirm Joined");
  });

  it("supports independent multiple offers and no global placed UI", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("joiningByOfferId");
    expect(workspace).toContain("rows.map");
    expect(workspace).toContain("StudentJourneyNav");
    expect(workspace).not.toContain("Successfully Placed");
    expect(workspace).not.toContain("Placement Completed");
    expect(workspace).not.toMatch(/global.?placed/i);
    expect(workspace).not.toContain("is_placed");
  });

  it("does not leak internal joining actor/audit fields", () => {
    const workspace = read(workspacePath);
    expect(workspace).not.toContain("created_by");
    expect(workspace).not.toContain("updated_by");
    expect(workspace).not.toContain("finalized_by");
    expect(workspace).not.toContain("corrected_by");
    expect(workspace).not.toContain("correction_reason");
    expect(workspace).not.toContain("audit_logs");
    expect(workspace).not.toContain("staff_remarks");
    expect(workspace).not.toContain("remarks");
  });

  it("handles joining load failure safely without inventing status", () => {
    const workspace = read(workspacePath);
    const page = read(pagePath);
    expect(page).toContain("joiningLoadError");
    expect(workspace).toContain("joiningLoadError");
    expect(workspace).toContain("Joining details are temporarily unavailable");
  });

  it("does not modify staff joining workspace, migration, or start Phase 12", () => {
    expect(existsSync(path.resolve(process.cwd(), staffJoiningPage))).toBe(true);
    expect(existsSync(path.resolve(process.cwd(), staffJoiningWorkspace))).toBe(true);
    const staff = read(staffJoiningWorkspace);
    expect(staff).toContain("Add Joining Record");
    expect(migration).toContain("create table public.placement_joinings");
    const workspace = read(workspacePath);
    expect(workspace).not.toContain("Phase 12");
    expect(workspace).not.toContain("placed_flag");
  });
});

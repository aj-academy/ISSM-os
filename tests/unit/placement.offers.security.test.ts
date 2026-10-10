import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260922140000_placement_offers.sql";
const service = read("src/server/services/placement/offers.ts");
const authz = read("src/server/authz/placement.ts");

describe("placement offers security contracts", () => {
  it("source eligibility asserts SELECTED result under PUBLISHED or CLOSED header", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
    const migration = read(migrationPath);
    expect(migration).toContain("SELECTED");
    expect(migration).toContain("PUBLISHED");
    expect(migration).toContain("CLOSED");
    expect(migration).toContain("PLACEMENT_OFFER_SOURCE_NOT_SELECTED");
    expect(migration).toContain("PLACEMENT_OFFER_SOURCE_NOT_PUBLISHED");
  });

  it("enforces uniqueness on final_selection_result_id to prevent duplicate offers", () => {
    const migration = read(migrationPath);
    expect(migration).toMatch(/unique index placement_offers_result_uidx/i);
    expect(migration).toContain("PLACEMENT_OFFER_DUPLICATE");
  });

  it("coordinator create goes through require_operator; publish needs is_placements_admin", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("placement_offer_require_operator()");
    expect(migration).toContain("is_placements_admin()");
    expect(migration).toContain("PLACEMENT_OFFER_FORBIDDEN_TRANSITION");
    // Service also asserts admin for publish/withdraw
    expect(authz).toContain("canPublishPlacementOffer");
    expect(service).toContain("assertCanPublishPlacementOffer");
    expect(service).toContain("assertCanWithdrawPlacementOffer");
  });

  it("student accept/decline RPCs are retired; staff decision requires placements admin", () => {
    const staffMigration = read(
      "supabase/migrations/20261009180000_placement_offers_staff_decision.sql",
    );
    expect(staffMigration).toContain("PLACEMENT_OFFER_STUDENT_DECISION_DISABLED");
    expect(staffMigration).toContain("record_placement_offer_decision");
    expect(staffMigration).toContain("is_placements_admin()");
    expect(staffMigration).toContain("PLACEMENT_OFFER_FORBIDDEN_DECISION");

    const acceptBody = staffMigration.slice(
      staffMigration.indexOf("create or replace function public.accept_own_placement_offer"),
      staffMigration.indexOf("create or replace function public.decline_own_placement_offer"),
    );
    expect(acceptBody).toContain("PLACEMENT_OFFER_STUDENT_DECISION_DISABLED");
    expect(acceptBody).not.toContain("p_student_id");

    expect(service).toContain("Students cannot accept or decline placement offers");
    expect(service).not.toContain('rpc("accept_own_placement_offer"');
    expect(service).toContain('rpc("record_placement_offer_decision"');
    expect(authz).toContain("canRecordPlacementOfferDecision");
    expect(authz).toContain("canDecideOwnPlacementOffer");
    expect(authz).toMatch(/canDecideOwnPlacementOffer[\s\S]*return false/);
  });

  it("student list hides DRAFT and READY_TO_PUBLISH statuses from student projection", () => {
    const migration = read(migrationPath);
    const studentFn = migration.slice(
      migration.indexOf("create or replace function public.list_own_placement_offers"),
    );
    expect(studentFn).toContain("status in ('PUBLISHED','ACCEPTED','DECLINED','WITHDRAWN','EXPIRED')");
    expect(studentFn).not.toContain("DRAFT");
  });

  it("student projection excludes staff_remarks and correction/actor columns", () => {
    const migration = read(migrationPath);
    const studentFn = migration.slice(
      migration.indexOf("create or replace function public.list_own_placement_offers"),
    );
    expect(studentFn).not.toContain("staff_remarks");
    expect(studentFn).not.toContain("correction_reason");
    expect(studentFn).not.toContain("corrected_by");
    expect(studentFn).not.toContain("published_by");
    expect(studentFn).not.toContain("withdrawn_by");
    expect(studentFn).not.toContain("created_by");
  });

  it("student RLS policy restricts to own student_id without broad student_profiles grants", () => {
    const migration = read(migrationPath);
    // Student select policy scopes to student's own row via student_profiles subquery
    expect(migration).toContain("placement_offers_select_own_student");
    expect(migration).toContain("student_id = (");
    // No broad INSERT/UPDATE/DELETE policy for students
    expect(migration).not.toMatch(
      /create policy\s+\w+_student\w*\s+on public\.placement_offers\s+for (insert|update|delete)/i,
    );
  });

  it("scopes all reads to institution via RPC (not browser params), uses authenticated client", () => {
    // All mutations go through security definer RPCs that derive institution from session
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
    // Must not pass institution as a browser-controlled param to any RPC
    expect(service).not.toContain("p_institution_id:");
    expect(service).not.toContain("p_actor_user_id:");
    // requirePlacementOperator / requireRole provides the authenticated session context
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain('requireRole(["STUDENT"])');
  });

  it("withdrawal requires a reason; correction requires a reason", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("PLACEMENT_OFFER_REASON_REQUIRED");
    // Withdrawal sets withdrawal_reason; correction sets correction_reason
    expect(migration).toContain("withdrawal_reason");
    expect(migration).toContain("correction_reason");
  });

  it("EXPIRED is a distinct terminal status from DECLINED", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("'EXPIRED'");
    expect(migration).toContain("'DECLINED'");
    // Lazy expiry sets EXPIRED before raising DEADLINE_PASSED
    expect(migration).toContain("PLACEMENT_OFFER_EXPIRED");
    expect(migration).toContain("PLACEMENT_OFFER_DEADLINE_PASSED");
    // The check constraint for DECLINED requires a decline_reason_code but EXPIRED does not
    expect(migration).toMatch(/placement_offers_declined_reason_check/);
  });

  it("does not invent new wide roles or bypass RPC security definer", () => {
    const migration = read(migrationPath);
    expect(migration).not.toContain("PLACEMENT_HEAD");
    expect(migration).not.toContain("PLACEMENT_OFFICER");
    expect(migration).not.toContain("enqueueNotification");
    expect(migration).toMatch(/security definer/);
  });
});

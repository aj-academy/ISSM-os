import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260926140000_placement_joinings.sql";
const service = read("src/server/services/placement/joinings.ts");
const authz = read("src/server/authz/placement.ts");

describe("placement joinings security contracts", () => {
  it("create_placement_joining requires offer status ACCEPTED — not DRAFT, PUBLISHED, etc.", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
    const migration = read(migrationPath);
    expect(migration).toContain("PLACEMENT_JOINING_OFFER_NOT_ACCEPTED");
    expect(migration).toContain("'ACCEPTED'");
  });

  it("enforces uniqueness on offer_id to prevent duplicate joinings", () => {
    const migration = read(migrationPath);
    expect(migration).toMatch(/unique \(offer_id\)/i);
    expect(migration).toContain("PLACEMENT_JOINING_DUPLICATE");
  });

  it("coordinator create goes through require_operator; finalize needs is_placements_admin", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("placement_joining_require_operator()");
    expect(migration).toContain("is_placements_admin()");
    expect(migration).toContain("PLACEMENT_JOINING_FORBIDDEN_FINALIZE");
    expect(authz).toContain("canFinalizePlacementJoining");
    expect(service).toContain("assertCanFinalizePlacementJoining");
    expect(service).toContain("assertCanCorrectPlacementJoining");
  });

  it("student list excludes finalized_by, corrected_*, created_by, updated_by, remarks", () => {
    const migration = read(migrationPath);
    const fnStart = migration.indexOf(
      "create or replace function public.list_own_placement_joinings",
    );
    const fnEnd = migration.indexOf("$$;", fnStart) + 3;
    const studentFn = migration.slice(fnStart, fnEnd);
    expect(studentFn).not.toContain("finalized_by");
    expect(studentFn).not.toContain("correction_reason");
    expect(studentFn).not.toContain("corrected_by");
    expect(studentFn).not.toContain("corrected_at");
    expect(studentFn).not.toContain("created_by");
    expect(studentFn).not.toContain("updated_by");
    expect(studentFn).not.toContain("remarks");
  });

  it("student RLS policy restricts to own student_id", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("placement_joinings_select_own_student");
    expect(migration).toContain("student_id = (");
    expect(migration).not.toMatch(
      /create policy\s+\w+_student\w*\s+on public\.placement_joinings\s+for (insert|update|delete)/i,
    );
  });

  it("scopes all reads to institution via RPC, uses authenticated client", () => {
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
    expect(service).not.toContain("p_institution_id:");
    expect(service).not.toContain("p_actor_user_id:");
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain('requireRole(["STUDENT"])');
  });

  it("ACCEPTED→WITHDRAWN blocked when joining exists (P10 guard)", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("PLACEMENT_OFFER_JOINING_EXISTS");
    const transitionFn = migration.slice(
      migration.indexOf("create or replace function public.transition_placement_offer"),
    );
    expect(transitionFn).toContain("PLACEMENT_OFFER_JOINING_EXISTS");
    expect(transitionFn).toContain("placement_joinings");
    expect(transitionFn).toContain("offer_id = p_id");
  });

  it("correction requires a reason", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("PLACEMENT_JOINING_CORRECTION_REASON_REQUIRED");
  });

  it("NOT_JOINED with OTHER reason requires text", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("PLACEMENT_JOINING_REASON_TEXT_REQUIRED");
  });

  it("does not invent new wide roles or bypass RPC security definer", () => {
    const migration = read(migrationPath);
    expect(migration).not.toContain("PLACEMENT_HEAD");
    expect(migration).not.toContain("PLACEMENT_OFFICER");
    expect(migration).not.toContain("enqueueNotification");
    expect(migration).toMatch(/security definer/);
  });

  it("does not set placed_flag, does not auto-complete drives, does not cross-offer automate", () => {
    const migration = read(migrationPath);
    expect(migration).not.toMatch(/placed_flag\s*=/i);
    expect(migration).not.toContain("COMPLETED");
    expect(migration).not.toContain("cross_offer");
  });
});

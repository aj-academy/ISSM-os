import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const openMigration = read("supabase/migrations/20260916131500_placement_drive_open_requires_eligibility.sql");
const phase2Atomic = read("supabase/migrations/20260916121500_placement_drive_atomic_transition.sql");
const driveService = read("src/server/services/placement/drives.ts");

describe("placement drive OPEN eligibility protection", () => {
  it("does not edit the committed Phase 2 atomic migration", () => {
    expect(phase2Atomic).not.toContain("placement_eligibility_generations");
    expect(phase2Atomic).not.toContain("PLACEMENT_DRIVE_ELIGIBILITY");
  });

  it("requires a current snapshot with at least one evaluated student before OPEN", () => {
    expect(openMigration).toContain("p_next_status = 'OPEN'");
    expect(openMigration).toContain("order by rule_version desc");
    expect(openMigration).toContain("g.rule_version = v_rule.rule_version");
    expect(openMigration).toContain("raise exception 'PLACEMENT_DRIVE_ELIGIBILITY'");
    expect(openMigration).toContain("v_generation.total_evaluated <= 0");
    expect(openMigration).toContain("raise exception 'PLACEMENT_DRIVE_ELIGIBILITY_EMPTY'");
    expect(openMigration).not.toContain("eligible_count > 0");
    expect(driveService).toContain("Generate the eligibility snapshot before opening this placement drive.");
    expect(driveService).toContain(
      "No students were available for eligibility evaluation. Review the academic student/enrolment data before opening this drive.",
    );
    expect(driveService.indexOf("PLACEMENT_DRIVE_ELIGIBILITY_EMPTY")).toBeLessThan(
      driveService.indexOf('message.includes("PLACEMENT_DRIVE_ELIGIBILITY"))'),
    );
  });

  it("keeps stale V1 snapshots from opening after a V2 rule change", () => {
    expect(openMigration).toContain("order by rule_version desc");
    expect(openMigration).toContain("g.rule_version = v_rule.rule_version");
    expect(openMigration.indexOf("order by rule_version desc")).toBeLessThan(
      openMigration.indexOf("g.rule_version = v_rule.rule_version"),
    );
  });

  it("preserves Phase 2 expected-status locking, cancellation, and required audit", () => {
    expect(openMigration).toContain("if v_drive.status <> p_expected_status then");
    expect(openMigration).toContain("and status = p_expected_status");
    expect(openMigration).toContain("PLACEMENT_DRIVE_CONFLICT");
    expect(openMigration).toContain("p_expected_status = 'IN_PROGRESS' and p_next_status in ('COMPLETED', 'CANCELLED')");
    expect(openMigration).not.toContain("p_expected_status = 'COMPLETED'");
    expect(openMigration).toContain("placement_drive_write_required_audit");
    expect(openMigration).not.toContain("p_institution_id");
    expect(driveService).toContain('rpc("transition_placement_drive"');
  });
});

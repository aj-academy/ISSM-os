import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260916130000_placements_eligibility.sql";
const migration = read(migrationPath);
const openMigration = read("supabase/migrations/20260916131500_placement_drive_open_requires_eligibility.sql");
const phase2Atomic = read("supabase/migrations/20260916121500_placement_drive_atomic_transition.sql");
const service = read("src/server/services/placement/eligibility.ts");
const driveService = read("src/server/services/placement/drives.ts");

const generateFn = migration.slice(
  migration.indexOf("create or replace function public.generate_placement_eligibility_snapshot"),
);
const createFn = migration.slice(
  migration.indexOf("create or replace function public.create_placement_eligibility_rule_version"),
  migration.indexOf("create or replace function public.generate_placement_eligibility_snapshot"),
);

describe("placement eligibility atomic snapshot", () => {
  it("generates snapshots through a Super Admin SECURITY DEFINER RPC", () => {
    expect(migration).toContain("create or replace function public.generate_placement_eligibility_snapshot");
    expect(migration).toContain("security definer");
    expect(migration).toContain("set search_path = public");
    expect(migration).toContain("public.is_super_admin()");
    expect(migration).toContain("public.current_app_user_institution_id()");
    expect(migration).toContain("auth.uid()");
    expect(migration).not.toContain("p_institution_id");
    expect(migration).not.toContain("p_actor_user_id");
    expect(migration).not.toContain("p_eligible");
    expect(migration).toContain("grant execute on function public.generate_placement_eligibility_snapshot");
  });

  it("inserts snapshot rows and the generation header before required audit", () => {
    expect(generateFn).toContain("insert into public.placement_eligibility_snapshots");
    expect(generateFn).toContain("insert into public.placement_eligibility_generations");
    expect(generateFn).toContain("placement_eligibility_write_required_audit");
    expect(generateFn).toContain("PLACEMENT_ELIGIBILITY_SNAPSHOT_GENERATED");
    expect(generateFn.indexOf("insert into public.placement_eligibility_snapshots")).toBeLessThan(
      generateFn.indexOf("perform public.placement_eligibility_write_required_audit"),
    );
    expect(generateFn.indexOf("insert into public.placement_eligibility_generations")).toBeLessThan(
      generateFn.indexOf("perform public.placement_eligibility_write_required_audit"),
    );
  });

  it("locks the drive and current rule, and rejects a duplicate generation", () => {
    expect(migration).toContain("for update");
    expect(migration).toContain("PLACEMENT_ELIGIBILITY_CONFLICT");
    expect(migration).toContain("v_drive.status <> 'DRAFT'");
    expect(service).toContain('rpc("generate_placement_eligibility_snapshot"');
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("evaluates students with set-based SQL rather than one request per student", () => {
    expect(migration).toContain("from public.student_profiles s");
    expect(migration).toContain("left join public.student_academic_enrolments e");
    expect(migration).not.toContain("loop");
    expect(service).not.toContain("eligible: true");
  });

  it("keeps the Phase 2 atomic transition file unchanged and extends OPEN in a new migration", () => {
    expect(phase2Atomic).not.toContain("PLACEMENT_DRIVE_ELIGIBILITY");
    expect(openMigration).toContain("create or replace function public.transition_placement_drive");
    expect(openMigration).toContain("PLACEMENT_DRIVE_ELIGIBILITY");
    expect(openMigration).toContain("placement_eligibility_generations");
    expect(openMigration).toContain("for update");
    expect(openMigration).toContain("perform public.placement_drive_write_required_audit");
    expect(openMigration.match(/perform public\.placement_drive_write_required_audit/g)?.length).toBe(1);
    expect(driveService).toContain("Generate the eligibility snapshot before opening this placement drive.");
  });
});

describe("placement eligibility atomic rule version creation", () => {
  it("creates rule versions through a Super Admin SECURITY DEFINER RPC", () => {
    expect(createFn).toContain("security definer");
    expect(createFn).toContain("set search_path = public");
    expect(createFn).toContain("auth.uid()");
    expect(createFn).toContain("public.current_app_user_is_active()");
    expect(createFn).toContain("public.is_super_admin()");
    expect(createFn).toContain("public.current_app_user_institution_id()");
    expect(createFn).not.toContain("p_institution_id");
    expect(createFn).not.toContain("p_actor_user_id");
    expect(createFn).not.toContain("p_rule_version");
    expect(migration).toContain("grant execute on function public.create_placement_eligibility_rule_version");
  });

  it("locks the DRAFT drive before calculating the next version", () => {
    expect(createFn).toContain("for update");
    expect(createFn).toContain("v_drive.status <> 'DRAFT'");
    expect(createFn.indexOf("for update")).toBeLessThan(createFn.indexOf("v_next :="));
    expect(createFn.indexOf("for update")).toBeLessThan(createFn.indexOf("order by rule_version desc"));
  });

  it("rejects cross-institution criteria and no-ops identical current criteria without audit", () => {
    expect(createFn).toContain("p.institution_id = v_inst");
    expect(createFn).toContain("b.institution_id = v_inst");
    expect(createFn).toContain("is not distinct from v_programme_ids");
    expect(createFn.indexOf("is not distinct from v_programme_ids")).toBeLessThan(
      createFn.indexOf("insert into public.placement_eligibility_rules"),
    );
    expect(createFn.indexOf("is not distinct from v_programme_ids")).toBeLessThan(
      createFn.indexOf("PLACEMENT_ELIGIBILITY_RULE_CREATED"),
    );
  });

  it("inserts the next immutable version and required audit in one transaction", () => {
    expect(createFn).toContain("insert into public.placement_eligibility_rules");
    expect(createFn).toContain("v_next := coalesce(v_rule.rule_version, 0) + 1");
    expect(createFn).toContain("PLACEMENT_ELIGIBILITY_RULE_CREATED");
    expect(createFn).toContain("placement_eligibility_write_required_audit");
    expect(createFn.indexOf("insert into public.placement_eligibility_rules")).toBeLessThan(
      createFn.indexOf("perform public.placement_eligibility_write_required_audit"),
    );
    expect(migration).toContain("placement_eligibility_rules_drive_version_uidx");
    expect(service).toContain('rpc("create_placement_eligibility_rule_version"');
    expect(service).not.toContain("writeAuditLog");
  });
});

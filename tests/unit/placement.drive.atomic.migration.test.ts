import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260916121500_placement_drive_atomic_transition.sql";
const migration = read(migrationPath);
const phase2 = read("supabase/migrations/20260916120000_placements_drives.sql");
const phase1 = read("supabase/migrations/20260916104500_placements_companies.sql");
const service = read("src/server/services/placement/drives.ts");

describe("placement drive atomic lifecycle", () => {
  it("is additive and does not rewrite earlier Placement migrations", () => {
    expect(phase1).not.toContain("transition_placement_drive");
    expect(phase2).not.toContain("transition_placement_drive");
    expect(migration).toContain("create or replace function public.transition_placement_drive");
  });

  it("uses authenticated Super Admin identity from the database, not browser arguments", () => {
    expect(migration).toContain("security definer");
    expect(migration).toContain("set search_path = public");
    expect(migration).toContain("public.is_super_admin()");
    expect(migration).toContain("public.current_app_user_institution_id()");
    expect(migration).toContain("auth.uid()");
    expect(migration).not.toContain("p_institution_id");
    expect(migration).not.toContain("p_actor_user_id");
    expect(migration).toContain("grant execute on function public.transition_placement_drive");
    expect(migration).toContain("to authenticated");
  });

  it("rejects students, faculty, and coordinators by requiring Super Admin", () => {
    expect(migration).toContain("if not public.is_super_admin() then");
    expect(migration).toContain("PLACEMENT_DRIVE_FORBIDDEN");
    expect(migration).not.toContain("is_faculty_coordinator()");
  });

  it("locks expected status and rejects stale transitions without a second audit", () => {
    expect(migration).toContain("for update");
    expect(migration).toContain("if v_drive.status <> p_expected_status then");
    expect(migration).toContain("and status = p_expected_status");
    expect(migration).toContain("PLACEMENT_DRIVE_CONFLICT");
    expect(migration.match(/perform public\.placement_drive_write_required_audit/g)?.length).toBe(1);
  });

  it("inserts audit in the same function so audit failure rolls back the transition", () => {
    expect(migration).toContain("insert into public.audit_logs");
    expect(migration).toContain("placement_drive_write_required_audit");
    expect(migration).toContain("Failure rolls back the caller transaction");
    expect(migration.indexOf("update public.placement_drives")).toBeLessThan(
      migration.indexOf("perform public.placement_drive_write_required_audit"),
    );
  });

  it("stores cancellation reason on the drive and in audit_logs.reason", () => {
    expect(migration).toContain("cancellation_reason = v_reason");
    expect(migration).toContain("cancelled_at = now()");
    expect(migration).toContain("cancelled_by = auth.uid()");
    expect(migration).toContain("when p_next_status = 'CANCELLED' then v_reason");
  });

  it("keeps COMPLETED and CANCELLED terminal", () => {
    expect(migration).not.toContain("p_expected_status = 'COMPLETED'");
    expect(migration).not.toContain("p_expected_status = 'CANCELLED'");
    expect(migration).toContain("p_expected_status = 'IN_PROGRESS' and p_next_status in ('COMPLETED', 'CANCELLED')");
  });

  it("writes the expected audit actions and omits internal notes", () => {
    expect(migration).toContain("PLACEMENT_DRIVE_OPENED");
    expect(migration).toContain("PLACEMENT_DRIVE_REGISTRATION_CLOSED");
    expect(migration).toContain("PLACEMENT_DRIVE_STARTED");
    expect(migration).toContain("PLACEMENT_DRIVE_COMPLETED");
    expect(migration).toContain("PLACEMENT_DRIVE_CANCELLED");
    expect(migration).not.toContain("internal_notes");
    expect(migration).not.toContain("job_description");
  });

  it("switches the application lifecycle service to the RPC and removes separate transition audit", () => {
    expect(service).toContain('rpc("transition_placement_drive"');
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
    expect(service).not.toContain("PLACEMENT_DRIVE_OPENED");
    expect(service).toContain("writeAuditLog");
    expect(service).toContain("PLACEMENT_DRIVE_CREATED");
  });
});

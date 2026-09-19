import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement selection security contracts", () => {
  it("publishes only through placements admin helpers and RPC gate", () => {
    const authz = read("src/server/authz/placement.ts");
    const service = read("src/server/services/placement/selection-stages.ts");
    const migration = read("supabase/migrations/20260918160000_placement_selection_stages.sql");
    expect(authz).toContain("canPublishPlacementSelectionResults");
    expect(authz).toContain('hasModuleAdminFor(moduleRoles, "PLACEMENTS")');
    expect(service).toContain("assertCanPublishPlacementSelectionResults");
    expect(migration).toContain("PLACEMENT_SELECTION_FORBIDDEN_PUBLISH");
    expect(migration).toContain("is_placements_admin()");
  });

  it("scopes reads to institution and uses authenticated client for mutations", () => {
    const service = read("src/server/services/placement/selection-stages.ts");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
    expect(service).toContain('eq("institution_id", session.user.institution_id)');
    expect(service).toContain("listStudentOwnPlacementSelectionStatus");
  });

  it("revokes public/anon execute and blocks direct table writes", () => {
    const migration = read("supabase/migrations/20260918160000_placement_selection_stages.sql");
    expect(migration).toMatch(
      /revoke all on function public\.create_placement_selection_stage[\s\S]*from public, anon/,
    );
    expect(migration).toContain("grant execute on function public.create_placement_selection_stage");
    expect(migration).toContain("to authenticated");
    expect(migration).not.toMatch(/grant insert on table public\.placement_selection_/i);
    expect(migration).not.toMatch(/grant update on table public\.placement_selection_/i);
  });

  it("student decision visibility requires published stage status", () => {
    const migration = read("supabase/migrations/20260918160000_placement_selection_stages.sql");
    const service = read("src/server/services/placement/selection-stages.ts");
    const studentUi = read(
      "src/components/placement/student-my-selection-status-workspace.tsx",
    );
    expect(migration).toContain("s.status = 'RESULTS_PUBLISHED'");
    expect(service).toContain('status === "RESULTS_PUBLISHED" || status === "CLOSED"');
    expect(studentUi).toContain("Pending");
    expect(studentUi).toContain('row.status === "RESULTS_PUBLISHED" || row.status === "CLOSED"');
  });

  it("does not accept browser-supplied actor fields for decisions", () => {
    const service = read("src/server/services/placement/selection-stages.ts");
    expect(service).toContain("upsert_placement_selection_decision");
    expect(service).not.toMatch(/p_entered_by/);
    expect(service).not.toMatch(/p_actor/);
  });

  it("records corrections through required audit helper", () => {
    const migration = read("supabase/migrations/20260918160000_placement_selection_stages.sql");
    expect(migration).toContain("placement_selection_write_required_audit");
    expect(migration).toContain("PLACEMENT_SELECTION_CORRECTION_REASON_REQUIRED");
    expect(migration).toContain("PLACEMENT_SELECTION_DECISION_UPSERTED");
  });
});

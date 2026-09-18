import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260918140000_placement_assessments.sql";
const service = read("src/server/services/placement/assessments.ts");
const actions = read("src/server/actions/placement.ts");
const authz = read("src/server/authz/placement.ts");

describe("placement assessment security contracts", () => {
  it("keeps publish restricted to placements admin helpers", () => {
    expect(authz).toContain("canPublishPlacementAssessmentResults");
    expect(authz).toContain("isGlobalSuperAdminRole");
    expect(authz).toContain("isModuleAdminRole");
    expect(authz).toContain('hasModuleAdminFor(moduleRoles, "PLACEMENTS")');
    expect(service).toContain('nextStatus === "RESULTS_PUBLISHED"');
    expect(service).toContain("assertCanPublishPlacementAssessmentResults");
  });

  it("scopes service reads to session institution and authenticated client", () => {
    expect(service).toContain('.eq("institution_id", session.user.institution_id)');
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
    expect(service).not.toContain("p_institution_id");
    expect(service).not.toContain("p_actor_user_id");
  });

  it("does not trust browser actor fields in assessment actions", () => {
    expect(actions).toContain("createPlacementAssessmentAction");
    expect(actions).toContain("upsertPlacementAssessmentResultAction");
    expect(actions).toContain("transitionPlacementAssessmentAction");
    const createAction = actions.slice(actions.indexOf("createPlacementAssessmentAction"));
    expect(createAction).toContain("formObject(formData)");
    expect(createAction).not.toContain("actorUserId");
    expect(createAction).not.toContain("markedByUserId");
  });

  it("requires migration to deny unauthenticated and enforce publish admin checks", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
    const migration = read(migrationPath);
    const transitionFn = migration.slice(
      migration.indexOf("create or replace function public.transition_placement_assessment"),
    );
    expect(transitionFn).toContain("PLACEMENT_ASSESSMENT_UNAUTHENTICATED");
    expect(transitionFn).toContain("PLACEMENT_ASSESSMENT_FORBIDDEN");
    expect(transitionFn).toMatch(/is_placements_admin\(\)|is_placement_operator\(\)/);
    expect(migration).toContain("is_placements_admin()");
    expect(migration).toContain("is_placement_operator()");
  });

  it("revokes public and anon execute on privileged assessment functions", () => {
    const migration = read(migrationPath);
    expect(migration).toContain("from public, anon");
    expect(migration).toMatch(
      /revoke all on function public\.create_placement_assessment/i,
    );
    expect(migration).toMatch(
      /revoke all on function public\.transition_placement_assessment/i,
    );
    expect(migration).toMatch(
      /revoke all on function public\.upsert_placement_assessment_result/i,
    );
    expect(migration).toMatch(
      /grant execute on function public\.create_placement_assessment/i,
    );
  });

  it("keeps direct authenticated mutation off assessment tables", () => {
    const migration = read(migrationPath);
    expect(migration).not.toMatch(
      /create policy\s+\w+\s+on public\.placement_assessments\s+for (insert|update|delete)/i,
    );
    expect(migration).not.toMatch(
      /grant (insert|update|delete) on table public\.placement_assessments/i,
    );
    expect(migration).not.toMatch(
      /grant (insert|update|delete) on table public\.placement_assessment_results/i,
    );
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  RETENTION_DRAFT_DEFAULTS,
  RETENTION_RECORD_CATEGORIES,
  isDeletionEligibilityResult,
  isRetentionRecordCategory,
  parseDeletionEligibilityEvaluation,
  parseLegalHoldList,
  parseRetentionPolicyList,
  retentionCategoryLabel,
} from "@/lib/data-protection/retention-governance";
import { TRASH_COVERAGE_CATALOG } from "@/lib/data-protection/trash-registry";
import { globalSuperAdminNavLinks } from "@/lib/navigation/global-super-admin-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261019180000_data_protection_retention_governance.sql",
);

describe("Phase 5A retention governance", () => {
  it("ships draft defaults that require approval and never invent mandatory law", () => {
    expect(RETENTION_DRAFT_DEFAULTS.length).toBe(RETENTION_RECORD_CATEGORIES.length);
    for (const draft of RETENTION_DRAFT_DEFAULTS) {
      expect(draft.requiresApproval).toBe(true);
      expect(draft.retentionDurationDays).toBeGreaterThan(0);
      expect(draft.notes.toLowerCase()).toMatch(/approval|legal|protected/);
    }
    expect(isRetentionRecordCategory("ADMISSIONS_LEAD")).toBe(true);
    expect(isRetentionRecordCategory("UNKNOWN")).toBe(false);
    expect(retentionCategoryLabel("STUDENT_RECORD")).toContain("Student");
  });

  it("migration is governance-only with RLS revoke and no physical delete", () => {
    expect(migration).toContain("Phase 5A");
    expect(migration).toContain("Does NOT physically delete");
    expect(migration).toContain("data_protection_retention_policies");
    expect(migration).toContain("data_protection_legal_holds");
    expect(migration).toContain("evaluate_data_protection_deletion_eligibility");
    expect(migration).toContain("is_canonical_global_super_admin()");
    expect(migration).toContain("force row level security");
    expect(migration).toMatch(/revoke all on table public\.data_protection_retention_policies/i);
    expect(migration).toMatch(/revoke all on table public\.data_protection_legal_holds/i);
    expect(migration).toMatch(/from public, anon, authenticated, service_role/i);
    expect(migration).toContain("LEGAL_HOLD_ACTIVE");
    expect(migration).toContain("data_protection_deletion_request_eligibility");
    expect(migration).toContain("pg_advisory_xact_lock");
    expect(migration).toContain("physicalPurgeAuthorized");
    expect(migration).toContain("false");
    expect(migration).not.toMatch(/delete from public\.admission_leads/i);
    expect(migration).not.toMatch(/truncate /i);
    expect(migration).not.toMatch(/storage\.objects/i);
    expect(migration).toContain("set search_path = public");
    expect(migration.toLowerCase()).toContain("security definer");
  });

  it("eligibility parser enforces BLOCKED / REVIEW_REQUIRED and never authorizes purge", () => {
    const blocked = parseDeletionEligibilityEvaluation({
      result: "BLOCKED",
      reason: "Active legal hold",
      reasons: ["Active legal hold", "Physical purge is not available in Phase 5A."],
      institutionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      recordCategory: "ADMISSIONS_LEAD",
      recordId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      activeLegalHoldCount: 2,
      policyId: null,
      policyVersion: null,
      retentionExpiresAt: null,
      requiresApproval: true,
      restoreCapable: true,
      physicalPurgeAuthorized: true,
    });
    expect(blocked?.result).toBe("BLOCKED");
    expect(blocked?.physicalPurgeAuthorized).toBe(false);
    expect(blocked?.activeLegalHoldCount).toBe(2);
    expect(isDeletionEligibilityResult("REVIEW_REQUIRED")).toBe(true);
    expect(parseDeletionEligibilityEvaluation({ result: "NOPE" })).toBeNull();
  });

  it("parses policy and hold lists with institution isolation fields", () => {
    const policies = parseRetentionPolicyList({
      code: "OK",
      items: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          institution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          institution_name: "Alpha",
          record_category: "ADMISSIONS_LEAD",
          retention_duration_days: 2555,
          retention_start_event: "DELETED_AT",
          applicable_statuses: ["DELETED"],
          policy_status: "DRAFT",
          is_active: false,
          effective_from: "2026-10-19",
          policy_version: 1,
          requires_approval: true,
          legal_hold_blocks_eligibility: true,
          notes: "draft",
          created_at: "2026-10-19T00:00:00Z",
          updated_at: "2026-10-19T00:00:00Z",
        },
      ],
    });
    expect(policies.items).toHaveLength(1);
    expect(policies.items[0]?.institutionName).toBe("Alpha");

    const holds = parseLegalHoldList({
      code: "OK",
      items: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          hold_reference: "ISSM-LH-2026-000001",
          institution_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          institution_name: "Alpha",
          title: "Hold",
          hold_reason: "Counsel directed litigation hold.",
          scope_type: "INSTITUTION",
          record_category: null,
          status: "ACTIVE",
          authorized_owner_user_id: "33333333-3333-4333-8333-333333333333",
          requested_by_user_id: "33333333-3333-4333-8333-333333333333",
          start_at: "2026-10-19T00:00:00Z",
          review_at: null,
          released_at: null,
          created_at: "2026-10-19T00:00:00Z",
          target_record_ids: [],
        },
      ],
    });
    expect(holds.items[0]?.holdReference).toContain("ISSM-LH-");
    expect(holds.items[0]?.status).toBe("ACTIVE");
  });

  it("wires GSA nav, page guard, server-only service, and trash registry entries", () => {
    expect(globalSuperAdminNavLinks.some((l) => l.key === "data-protection-retention")).toBe(true);
    expect(TRASH_COVERAGE_CATALOG.some((e) => e.entityType === "RETENTION_POLICY")).toBe(true);
    expect(TRASH_COVERAGE_CATALOG.some((e) => e.entityType === "LEGAL_HOLD")).toBe(true);

    const page = read("src/app/(protected)/super-admin/data-protection/retention/page.tsx");
    expect(page).toContain("guardCanonicalGlobalSuperAdminRoute");
    expect(page).toContain("DataProtectionRetentionWorkspace");
    expect(page).toContain("isRetentionGovernanceEnabled");

    const service = read("src/server/services/data-protection/retention-governance.ts");
    expect(service).toContain('import "server-only"');
    expect(service).toContain("requireCanonicalGlobalSuperAdmin");
    expect(service).toContain("assertRetentionGovernanceEnabled");
    expect(service).toContain("evaluate_data_protection_deletion_eligibility");
    expect(service).not.toMatch(/\.delete\(/);
    expect(service).not.toMatch(/storage\.from/);

    const actions = read("src/server/actions/data-protection-retention.ts");
    expect(actions).toContain('"use server"');
    expect(actions).toContain("requireCanonicalGlobalSuperAdmin");
    expect(actions).toContain("assertRetentionGovernanceEnabled");
    expect(actions).toContain("evaluateDeletionEligibilityAction");

    const ui = read("src/components/super-admin/data-protection-retention-workspace.tsx");
    expect(ui).toContain("Physical purge is not available");
    expect(ui).toContain("Evaluate (read-only)");
    expect(ui).toContain("Retention governance not yet enabled");
  });

  it("SQL eligibility blocks student records and active legal holds", () => {
    expect(migration).toContain("STUDENT_RECORD");
    expect(migration).toContain("Student records are protected");
    expect(migration).toContain("Active legal hold");
    expect(migration).toContain("No active retention policy");
    expect(migration).toContain("Phase 5A returns no physical deletion authorization");
    expect(migration).toContain("data_protection_record_has_active_legal_hold");
  });
});

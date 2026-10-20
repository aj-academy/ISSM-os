import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseGovernanceReport } from "@/lib/data-protection/governance-report";
import {
  LEGAL_HOLD_STATUSES,
  parseLegalHoldList,
} from "@/lib/data-protection/retention-governance";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261020200000_data_protection_phase5c_governance_hardening.sql",
);

describe("Phase 5C governance hardening", () => {
  it("migration enforces dual-control release and default-OFF mutation latch", () => {
    expect(migration).toContain("Phase 5C");
    expect(migration).toContain("retention_governance_mutations_enabled");
    expect(migration).toContain("data_protection_assert_retention_mutations_enabled");
    expect(migration).toContain("PENDING_RELEASE");
    expect(migration).toContain("request_data_protection_legal_hold_release");
    expect(migration).toContain("approve_data_protection_legal_hold_release");
    expect(migration).toContain("reject_data_protection_legal_hold_release");
    expect(migration).toContain("requester cannot approve their own hold release");
    expect(migration).toContain("status in ('ACTIVE', 'PENDING_RELEASE')");
    expect(migration).toContain("data_protection_count_protective_legal_holds");
    expect(migration).toContain("data_protection_build_deletion_retention_summary");
    expect(migration).toContain("evaluate_data_protection_deletion_eligibility");
    expect(migration).toContain("list_data_protection_lead_governance_indicators");
    expect(migration).toContain("pendingReleaseApprovals");
    expect(migration).toContain("policiesAwaitingApproval");
    expect(migration).toContain("physicalPurgeAuthorized");
    expect(migration).toContain("default false");
    expect(migration).toContain("from service_role");
    expect(migration).not.toMatch(/delete from public\.admission_leads/i);
    expect(migration).not.toMatch(/\btruncate\b/i);
    expect(migration).not.toMatch(/retention_governance_mutations_enabled\s*=\s*true/i);
  });

  it("legal hold statuses include PENDING_RELEASE", () => {
    expect(LEGAL_HOLD_STATUSES).toContain("PENDING_RELEASE");
    const parsed = parseLegalHoldList({
      code: "OK",
      items: [
        {
          id: "11111111-1111-1111-1111-111111111111",
          hold_reference: "LH-1",
          institution_id: "22222222-2222-2222-2222-222222222222",
          title: "Hold",
          hold_reason: "Counsel review pending authorization.",
          scope_type: "INSTITUTION",
          status: "PENDING_RELEASE",
          authorized_owner_user_id: "33333333-3333-3333-3333-333333333333",
          requested_by_user_id: "33333333-3333-3333-3333-333333333333",
          release_requested_by_user_id: "44444444-4444-4444-4444-444444444444",
          created_at: "2026-10-19T00:00:00Z",
        },
      ],
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]?.status).toBe("PENDING_RELEASE");
    expect(parsed.items[0]?.releaseRequestedByUserId).toBe(
      "44444444-4444-4444-4444-444444444444",
    );
  });

  it("governance report parser includes Phase 5C queues", () => {
    const ok = parseGovernanceReport({
      code: "OK",
      policies: [],
      coverage: [],
      activeHolds: [{ id: "a" }],
      pendingHolds: [{ id: "p" }],
      pendingHoldReviews: [],
      blockedDeletionRequests: [{ id: "b" }],
      expiringRetention: [],
      pendingReleaseApprovals: [{ id: "r" }],
      policiesAwaitingApproval: [{ id: "d" }],
      physicalPurgeAuthorized: true,
    });
    expect(ok.physicalPurgeAuthorized).toBe(false);
    expect(ok.pendingHolds).toHaveLength(1);
    expect(ok.pendingReleaseApprovals).toHaveLength(1);
    expect(ok.policiesAwaitingApproval).toHaveLength(1);
  });

  it("wires dual-control UI, trash soft labels, and latch-aware services", () => {
    const retentionUi = read("src/components/super-admin/data-protection-retention-workspace.tsx");
    expect(retentionUi).toContain("Request release");
    expect(retentionUi).toContain("Approve release");
    expect(retentionUi).toContain("Reject release");
    expect(retentionUi).toContain("Pending release approvals");
    expect(retentionUi).toContain("Policies awaiting approval");

    const trashUi = read("src/components/super-admin/data-protection-trash-workspace.tsx");
    expect(trashUi).toContain("governanceSoftLabel");
    expect(trashUi).toContain("Governance");

    const trashService = read("src/server/services/data-protection/centralized-trash.ts");
    expect(trashService).toContain("list_data_protection_lead_governance_indicators");
    expect(trashService).toContain("governanceSoftStatusLabel");

    const service = read("src/server/services/data-protection/retention-governance.ts");
    expect(service).toContain("request_data_protection_legal_hold_release");
    expect(service).toContain("approve_data_protection_legal_hold_release");
    expect(service).toContain("reject_data_protection_legal_hold_release");
    expect(service).toContain("retention governance mutations disabled");

    const actions = read("src/server/actions/data-protection-retention.ts");
    expect(actions).toContain("requestLegalHoldReleaseAction");
    expect(actions).toContain("approveLegalHoldReleaseAction");
    expect(actions).toContain("rejectLegalHoldReleaseAction");
  });
});

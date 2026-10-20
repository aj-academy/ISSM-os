import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  governanceSoftStatusLabel,
  parseDeletionRequestPreview,
  softGovernanceLabelFromEligibility,
} from "@/lib/data-protection/deletion-requests";
import { parseGovernanceReport } from "@/lib/data-protection/governance-report";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261020190000_data_protection_phase5b_governance_integration.sql",
);

describe("Phase 5B governance integration", () => {
  it("migration preserves Phase 5A and never purges", () => {
    expect(migration).toContain("Phase 5B");
    expect(migration).toContain("preview_data_protection_deletion_request");
    expect(migration).toContain("retentionGovernance");
    expect(migration).toContain("list_data_protection_governance_report");
    expect(migration).toContain("get_data_protection_record_governance_indicator");
    expect(migration).toContain("requester cannot approve their own legal hold");
    expect(migration).toContain("policy creator cannot activate a policy that requires approval");
    expect(migration).toContain("RETENTION_BLOCKED");
    expect(migration).toContain("Institution staff receive soft status only");
    expect(migration).toContain("physicalPurgeAuthorized");
    expect(migration).toContain("false");
    expect(migration).not.toMatch(/delete from public\.admission_leads/i);
    expect(migration).not.toMatch(/\btruncate\b/i);
    expect(migration).toContain("set search_path = public");
    expect(migration.toLowerCase()).toContain("security definer");
  });

  it("preview parser fails closed and never authorizes purge", () => {
    const preview = parseDeletionRequestPreview({
      code: "OK",
      retentionNote: "Category ADMISSIONS_LEAD · status BLOCKED",
      retentionGovernance: {
        available: true,
        failClosed: false,
        recordCategory: "ADMISSIONS_LEAD",
        eligibilityStatus: "BLOCKED",
        softStatus: "LEGAL_HOLD_ACTIVE",
        policyId: null,
        policyVersion: null,
        activeHold: true,
        activeHoldCount: 2,
        blockingReasons: ["Active legal hold(s) protect this record (2)."],
        physicalPurgeAuthorized: true,
      },
      purgeAuthorized: true,
      dependencies: {},
      warnings: [],
      audit: [],
    });
    expect(preview.purgeAuthorized).toBe(false);
    expect(preview.retentionGovernance?.physicalPurgeAuthorized).toBe(false);
    expect(preview.retentionGovernance?.activeHold).toBe(true);
    expect(preview.retentionGovernance?.blockingReasons.length).toBe(1);

    const missing = parseDeletionRequestPreview({
      code: "OK",
      dependencies: {},
      warnings: [],
      audit: [],
    });
    expect(missing.retentionNote.toLowerCase()).toMatch(/fail closed|unavailable|not configured/);
  });

  it("soft staff labels never expose confidential hold reasons", () => {
    expect(governanceSoftStatusLabel("LEGAL_HOLD_ACTIVE")).toBe("LEGAL HOLD ACTIVE");
    expect(softGovernanceLabelFromEligibility("LEGAL_HOLD_ACTIVE")).toBe("LEGAL HOLD ACTIVE");
    expect(softGovernanceLabelFromEligibility("ELIGIBLE")).toBe("RETENTION ACTIVE");
    expect(softGovernanceLabelFromEligibility("ARCHIVE_MISSING")).toBe("DELETION BLOCKED");
  });

  it("governance report parser stays fail-closed", () => {
    const unavailable = parseGovernanceReport({
      code: "UNAVAILABLE",
      message: "missing",
      physicalPurgeAuthorized: true,
    });
    expect(unavailable.code).toBe("UNAVAILABLE");
    expect(unavailable.physicalPurgeAuthorized).toBe(false);
    expect(unavailable.policies).toEqual([]);

    const ok = parseGovernanceReport({
      code: "OK",
      policies: [{ id: "1" }],
      coverage: [{ has_active_policy: false }],
      activeHolds: [],
      pendingHoldReviews: [],
      blockedDeletionRequests: [],
      expiringRetention: [],
    });
    expect(ok.policies).toHaveLength(1);
    expect(ok.coverage).toHaveLength(1);
  });

  it("wires preview UI, reporting tab, and staff soft labels", () => {
    const gsaUi = read("src/components/super-admin/data-protection-requests-workspace.tsx");
    expect(gsaUi).toContain("retentionGovernance");
    expect(gsaUi).toContain("Physical purge authorized: No");

    const retentionUi = read("src/components/super-admin/data-protection-retention-workspace.tsx");
    expect(retentionUi).toContain("Governance report");
    expect(retentionUi).toContain("ReportingPanel");

    const staffUi = read("src/components/admissions/deletion-requests-workspace.tsx");
    expect(staffUi).toContain("LEGAL HOLD ACTIVE");
    expect(staffUi).toContain("Soft staff-safe labels only");
    expect(staffUi).not.toContain("hold_reason");

    const service = read("src/server/services/data-protection/retention-governance.ts");
    expect(service).toContain("list_data_protection_governance_report");
    expect(service).toContain("assertRetentionGovernanceEnabled");
  });
});

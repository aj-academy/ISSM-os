import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  canManageAdmissionsLeadOps,
  canManageAdmissionsLeadSources,
} from "@/lib/admissions/access";
import { resolveIntakeSource } from "@/lib/admissions/lead-intake-helpers";
import { buildSourceAttributionView } from "@/lib/admissions/source-attribution";
import type { RoleCode } from "@/types/roles";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions lead source permissions", () => {
  const moduleRoles = [{ module: "ADMISSIONS" as const, role: "MODULE_ADMIN" as const }];

  it("allows Super Admin / MODULE_ADMIN / ADMISSIONS_ADMIN to manage source master", () => {
    expect(
      canManageAdmissionsLeadSources(["GLOBAL_SUPER_ADMIN"] as RoleCode[], true, [], null),
    ).toBe(true);
    expect(canManageAdmissionsLeadSources([], true, moduleRoles, null)).toBe(true);
    expect(canManageAdmissionsLeadSources([], true, [], "ADMISSIONS_ADMIN")).toBe(true);
  });

  it("denies Managers and Counsellors from source master management", () => {
    expect(canManageAdmissionsLeadSources([], true, [], "ADMISSIONS_MANAGER")).toBe(false);
    expect(canManageAdmissionsLeadSources([], true, [], "COUNSELLOR")).toBe(false);
  });

  it("still allows Managers lead-ops while denying source master", () => {
    expect(canManageAdmissionsLeadOps([], true, [], "ADMISSIONS_MANAGER")).toBe(true);
    expect(canManageAdmissionsLeadSources([], true, [], "ADMISSIONS_MANAGER")).toBe(false);
  });
});

describe("admissions lead source attribution architecture", () => {
  const migration = read(
    "supabase/migrations/20261003180000_admissions_lead_source_master_attribution.sql",
  );
  const service = read("src/server/services/admissions/lead-sources.ts");

  it("adds institution-scoped source master with soft deactivate", () => {
    expect(migration).toContain("admission_lead_sources");
    expect(migration).toContain("is_admissions_lead_source_manager");
    expect(migration).toContain("is_active");
    expect(migration).not.toMatch(/delete policy admission_lead_sources/i);
  });

  it("adds attribution history with single primary per lead", () => {
    expect(migration).toContain("admission_lead_source_attributions");
    expect(migration).toContain("admission_lead_source_attributions_one_primary_uidx");
    expect(migration).toContain("is_primary");
  });

  it("backs up primary source change audit", () => {
    expect(migration).toContain("admission_lead_primary_source_changes");
    expect(migration).toContain("reason");
  });

  it("implements first-source-primary and append-only subsequent attributions", () => {
    expect(service).toContain("recordLeadSourceAttribution");
    expect(service).toContain("const isPrimary = !primaryExisting");
    expect(service).toContain("changeLeadPrimarySource");
    expect(service).toContain("LEAD_PRIMARY_SOURCE_CHANGED");
    expect(service).toContain("listLeadPrimarySourceChanges");
    expect(service).toContain("Never rewrite primary");
  });

  it("preserves legacy admission_leads.source column for reporting", () => {
    expect(migration).toContain("add column if not exists primary_source_id");
    expect(migration).toContain("drop constraint if exists admission_leads_source_check");
    expect(service).toContain("source: source.code");
  });
});

describe("admissions lead source resolution for vendors", () => {
  it("maps seeded aliases and passes through vendor catalogue codes", () => {
    expect(resolveIntakeSource("Meta Ads")).toBe("META_LEAD_ADS");
    expect(resolveIntakeSource("Vendor Alpha")).toBe("VENDOR_ALPHA");
    expect(resolveIntakeSource("vendor  beta")).toBe("VENDOR_BETA");
    const helpers = readFileSync("src/lib/admissions/lead-intake-helpers.ts", "utf8");
    expect(helpers).toContain("isAcceptableIntakeSourceCode");
    const engine = readFileSync("src/server/services/admissions/intake/engine.ts", "utf8");
    expect(engine).toContain("isAcceptableIntakeSourceCode");
    const sources = readFileSync("src/server/services/admissions/lead-sources.ts", "utf8");
    expect(sources).toContain("createServiceRoleClient");
    const inbox = readFileSync("src/server/services/admissions/lead-duplicate-inbox.ts", "utf8");
    expect(inbox).toContain("createServiceRoleClient");
  });

  it("keeps first attribution as primary display and lists additional vendors", () => {
    const view = buildSourceAttributionView({
      lead: {
        id: "11111111-1111-1111-1111-111111111111",
        lead_number: "L-1",
        source: "VENDOR_ALPHA",
        external_provider: null,
        external_form_or_campaign: null,
        converted_application_id: null,
      },
      attributions: [
        {
          id: "a1",
          institution_id: "i1",
          lead_id: "11111111-1111-1111-1111-111111111111",
          source_id: "s1",
          origin: "IMPORT",
          is_primary: true,
          first_seen_at: "2026-10-01T10:31:00.000Z",
          last_seen_at: "2026-10-01T10:31:00.000Z",
          import_batch_id: "b1",
          form_or_campaign: "IMP-104",
          source_code: "VENDOR_ALPHA",
          source_name: "Vendor Alpha",
        },
        {
          id: "a2",
          institution_id: "i1",
          lead_id: "11111111-1111-1111-1111-111111111111",
          source_id: "s2",
          origin: "IMPORT",
          is_primary: false,
          first_seen_at: "2026-10-02T16:12:00.000Z",
          last_seen_at: "2026-10-02T16:12:00.000Z",
          import_batch_id: "b2",
          form_or_campaign: "IMP-108",
          source_code: "VENDOR_BETA",
          source_name: "Vendor Beta",
        },
      ],
    });
    expect(view.primarySourceLabel).toBe("Vendor Alpha");
    expect(view.additionalSourceLabels).toEqual(["Vendor Beta"]);
    expect(view.subsequentTouchpoints).toHaveLength(2);
    expect(view.enrollmentAttributionLabel).toBe("Vendor Alpha");
  });
});

describe("admissions import duplicate source preservation", () => {
  it("preserves import attribution via set-based RPC (no chunk double-write helper)", () => {
    const chunks = read("src/server/services/admissions/lead-import-chunks.ts");
    const bulkSql = read(
      "supabase/migrations/20261201121000_admissions_bulk_lead_import_setbased.sql",
    );
    const engine = read("src/server/services/admissions/intake/engine.ts");
    expect(chunks).toContain("admissions_bulk_import_process_valid_chunk");
    expect(chunks).toContain("processPreviewDuplicateRows");
    expect(chunks).not.toContain("attributeImportSource");
    expect(bulkSql).toContain("admission_lead_source_attributions");
    expect(bulkSql).toContain("DUPLICATE");
    expect(bulkSql).toContain("origin");
    expect(engine).toContain("importBatchId");
    expect(engine).toContain('origin: payload.provider === "MANUAL_IMPORT" ? "IMPORT" : "INTEGRATION"');
    expect(engine).toContain("isDuplicate: true");
  });
});

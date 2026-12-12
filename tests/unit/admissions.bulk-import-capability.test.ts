import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertCanBulkImportAdmissionsLeads,
  canBulkImportAdmissionsLeads,
} from "@/lib/admissions/access";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("scoped bulk lead import capability", () => {
  it("grants import to Lead Ops or explicit capability", () => {
    expect(
      canBulkImportAdmissionsLeads({ canManageLeadOps: true, hasBulkImportCapability: false }),
    ).toBe(true);
    expect(
      canBulkImportAdmissionsLeads({ canManageLeadOps: false, hasBulkImportCapability: true }),
    ).toBe(true);
    expect(
      canBulkImportAdmissionsLeads({ canManageLeadOps: false, hasBulkImportCapability: false }),
    ).toBe(false);
  });

  it("asserts forbidden without grant", () => {
    expect(() => assertCanBulkImportAdmissionsLeads(false)).toThrow(/bulk import/i);
  });

  it("wires authz, UI, service, and migration", () => {
    const authz = read("src/server/authz/admissions.ts");
    const subnav = read("src/components/admissions/lead-desk-subnav.tsx");
    const wizard = read("src/components/admissions/lead-imports-workspace.tsx");
    const batchDetail = read("src/components/admissions/lead-import-batch-detail.tsx");
    const chunks = read("src/server/services/admissions/lead-import-chunks.ts");
    const service = read("src/server/services/admissions/lead-import.ts");
    const migration = read(
      "supabase/migrations/20261211170000_admissions_bulk_lead_import_capability.sql",
    );

    expect(authz).toContain("canBulkImportLeads");
    expect(authz).toContain("requireAdmissionsBulkLeadImporter");
    expect(authz).toContain("bulk_lead_import");
    expect(subnav).toContain("canBulkImportLeads");
    expect(subnav).toContain("Import history");
    expect(subnav).toContain("#import-history");
    const nav = read("src/lib/navigation/module-links.ts");
    expect(nav).toContain("showImports");
    expect(nav).toContain("canBulkImportLeads");
    expect(wizard).toContain("scopedSelfAssignImporter");
    expect(wizard).toContain("Assigned to");
    expect(wizard).toContain('id="import-history"');
    expect(batchDetail).toContain("canBulkImportLeads");
    expect(batchDetail).toContain("canRunImportActions");
    expect(chunks).toContain("recordDuplicateSubmission");
    expect(chunks).toContain("actorUserId: batch.uploaded_by");
    expect(service).toContain("requireAdmissionsBulkLeadImporter");
    expect(service).toContain("forcedSelfAssign");
    expect(migration).toContain("is_admissions_bulk_lead_importer");
    expect(migration).toContain("admission_staff_capability_overrides");
    expect(migration).toContain("admissions_can_access_import_batch");
    expect(migration).toContain("guard_admission_lead_import_batch_ownership");
    expect(migration).toContain("guard_admission_lead_import_row_assignment");
    expect(migration).toContain("current_user <> 'authenticated'");
    expect(migration).toContain("uploaded_by = (select auth.uid())");
    expect(migration).toContain("b.archived_at is null");
    expect(migration).toContain("new.created_lead_id is not null");
    expect(migration).toContain(
      "grant select, update on table public.admission_lead_import_batches to service_role;",
    );
    expect(migration).not.toContain("is_admissions_leads_reader()");
  });
});

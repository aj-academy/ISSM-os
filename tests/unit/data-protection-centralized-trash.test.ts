import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/data-protection/centralized-trash.ts");
const actions = read("src/server/actions/data-protection-trash.ts");
const page = read("src/app/(protected)/super-admin/data-protection/trash/page.tsx");
const phase1 = read("src/server/services/data-protection/lead-restore.ts");
const phase2 = read("src/server/services/data-protection/deletion-requests.ts");
const migrationPhase1 = read(
  "supabase/migrations/20261015133000_data_protection_admission_lead_restore.sql",
);
const migrationPhase2 = read(
  "supabase/migrations/20261015180000_data_protection_deletion_requests.sql",
);

describe("centralized trash service contracts", () => {
  it("routes list/preview/restore through canonical GSA and Phase 1 lead adapters", () => {
    expect(service).toContain("requireCanonicalGlobalSuperAdmin");
    expect(service).toContain("listDeletedLeadsForDataProtection");
    expect(service).toContain("previewAdmissionLeadRestore");
    expect(service).toContain("restoreAdmissionDeletedLead");
    expect(service).toContain("isRecoverableTrashEntityType");
    expect(service).toContain("rejectUnsupportedEntity");
    expect(service).not.toContain("service_role");
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("rejects unsupported entity types and does not invent generic SQL table names", () => {
    expect(service).toContain("Trash recovery is not available for entity type");
    expect(service).not.toContain("fromClientTable");
    expect(service).not.toContain("DELETE FROM");
    expect(service).not.toContain("purge");
    expect(actions).toContain("previewCentralizedTrashRestoreAction");
    expect(actions).toContain("restoreCentralizedTrashRecordAction");
  });

  it("keeps the trash page on the centralized list entrypoint", () => {
    expect(page).toContain("listCentralizedTrash");
    expect(page).toContain("guardCanonicalGlobalSuperAdminRoute");
    expect(page).not.toContain("Centralized recovery for supported soft-deleted records");
    expect(page).not.toContain("Permanent deletion is not available");
  });

  it("preserves Phase 1 restore and Phase 2 request semantics", () => {
    expect(phase1).toContain("restore_admission_deleted_lead");
    expect(phase1).toContain("list_data_protection_deleted_leads");
    expect(phase2).toContain("approve_data_protection_deletion_request");
    expect(migrationPhase1).toContain("is_canonical_global_super_admin");
    expect(migrationPhase2).toContain("purgeAuthorized");
    expect(migrationPhase2).toContain("approval must not mutate lead rows");
  });
});

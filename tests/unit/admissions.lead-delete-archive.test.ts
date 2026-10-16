import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261004140000_admissions_deleted_leads_archive.sql",
);
const service = read("src/server/services/admissions/leads.ts");
const actions = read("src/server/actions/admissions-leads.ts");
const workspace = read("src/components/admissions/leads-workspace.tsx");
const moreMenu = read("src/components/admissions/lead-row-more-menu.tsx");
const gsaPage = read("src/app/(protected)/super-admin/deleted-leads/page.tsx");
const trashPage = read("src/app/(protected)/super-admin/data-protection/trash/page.tsx");
const centralizedTrash = read(
  "src/server/services/data-protection/centralized-trash.ts",
);
const gsaNav = read("src/lib/navigation/global-super-admin-links.ts");
const validation = read("src/lib/validation/admissions.ts");

describe("admissions lead delete archive", () => {
  it("adds soft-delete columns and Super Admin retention table", () => {
    expect(migration).toContain("deleted_at");
    expect(migration).toContain("admission_deleted_leads");
    expect(migration).toContain("is_global_super_admin");
    expect(migration).toContain("is_admissions_leads_writer");
  });

  it("archives then soft-deletes, excluding deleted leads from CRM lists", () => {
    expect(service).toContain("export async function deleteLeads");
    expect(service).toContain("admission_deleted_leads");
    expect(service).toContain("LEAD_DELETED");
    expect(service).toContain('.is("deleted_at", null)');
    expect(service).toContain("listDeletedLeadsForSuperAdmin");
    expect(service).toContain("requireGlobalSuperAdmin");
  });

  it("exposes single and bulk delete actions", () => {
    expect(actions).toContain("deleteLeadAction");
    expect(actions).toContain("bulkDeleteLeadsAction");
    expect(actions).toContain("/super-admin/deleted-leads");
    expect(validation).toContain("admissionLeadBulkDeleteSchema");
  });

  it("wires Command Desk multi-select Delete and Super Admin page", () => {
    expect(workspace).toContain("bulkDeleteLeadsAction");
    expect(workspace).toContain("handleBulkDelete");
    expect(workspace).toContain("Delete");
    expect(moreMenu).toContain("deleteLeadAction");
    expect(gsaNav).toContain("/super-admin/data-protection/trash");
    expect(gsaPage).toContain("/super-admin/data-protection/trash");
    // Phase 3: page -> listCentralizedTrash -> Phase 1 Admissions lead adapter
    expect(trashPage).toContain("listCentralizedTrash");
    expect(trashPage).toContain("guardCanonicalGlobalSuperAdminRoute");
    expect(trashPage).toContain("Trash & Recovery");
    expect(centralizedTrash).toContain("requireCanonicalGlobalSuperAdmin");
    expect(centralizedTrash).toContain("listDeletedLeadsForDataProtection");
    expect(centralizedTrash).toContain("isRecoverableTrashEntityType");
    expect(centralizedTrash).toContain("rejectUnsupportedEntity");
  });
});

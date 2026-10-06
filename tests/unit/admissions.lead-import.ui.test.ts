import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const listPage = read("src/app/(protected)/admissions/imports/page.tsx");
const detailPage = read("src/app/(protected)/admissions/imports/[batchId]/page.tsx");
const templateRoute = read("src/app/(protected)/admissions/imports/template/route.ts");
const workspace = read("src/components/admissions/lead-imports-workspace.tsx");
const detail = read("src/components/admissions/lead-import-batch-detail.tsx");
const nav = read("src/lib/navigation/module-links.ts");
const leadsWorkspace = read("src/components/admissions/leads-workspace.tsx");

describe("admissions lead import UI contracts", () => {
  it("wires the imports list route with staff auth and real batch data", () => {
    expect(listPage).toContain("guardAdmissionsStaffRoute");
    expect(listPage).toContain("listLeadImportBatches");
    expect(listPage).toContain("AdmissionsLeadImportsWorkspace");
    expect(listPage).toContain("canManageLeadOps");
  });

  it("wires the batch detail route with real row data", () => {
    expect(detailPage).toContain("guardAdmissionsStaffRoute");
    expect(detailPage).toContain("getLeadImportBatch");
    expect(detailPage).toContain("AdmissionsLeadImportBatchDetail");
  });

  it("downloads the CSV template via getLeadImportTemplateCsv", () => {
    expect(templateRoute).toContain("guardAdmissionsStaffRoute");
    expect(templateRoute).toContain("getLeadImportTemplateCsv");
    expect(templateRoute).toContain("text/csv");
  });

  it("shows upload/preview history with the required columns and gates mutations behind canManageLeadOps", () => {
    expect(workspace).toContain("previewLeadImportAction");
    expect(workspace).toContain("canManageLeadOps");
    expect(workspace).toContain("File");
    expect(workspace).toContain("Uploaded");
    expect(workspace).toContain("By");
    expect(workspace).toContain("Rows");
    expect(workspace).toContain("Status");
    expect(workspace).toContain("Drop your lead list here");
    expect(workspace).toContain("Drag & drop");
    expect(workspace).toContain("Choose file");
    expect(workspace).toContain("Required columns after mapping");
    expect(workspace).toContain("Column mapping");
    expect(workspace).toContain("Download Sample CSV");
    expect(workspace).toContain("Sample CSV");
    expect(workspace).not.toContain("Or choose a file. Headers are inspected automatically.");
    expect(workspace).not.toMatch(/className="block w-full max-w-sm text-sm"/);
    expect(workspace).not.toMatch(/dummy|mock data|fake lead/i);
  });

  it("shows the row-level preview summary, confirm import, and rejected export", () => {
    expect(detail).toContain("confirmLeadImportAction");
    expect(detail).toContain("discardLeadImportOptionalFieldsAction");
    expect(detail).toContain("exportLeadImportRejectedCsvAction");
    expect(detail).toContain("exportLeadImportDuplicateCsvAction");
    expect(detail).toContain("Download Invalid Rows");
    expect(detail).toContain("Download Duplicate Rows");
    expect(detail).toContain("NEEDS_REVIEW");
    expect(detail).toContain("Resolve Issues to Continue");
    expect(detail).toContain("Import without optional fields");
    expect(detail).toContain("Counsellor");
    expect(detail).toContain("canManageLeadOps");
    expect(detail).not.toMatch(/dummy|mock data|fake lead/i);
  });

  it("adds the Imports link to the Operations nav group for admins", () => {
    expect(nav).toContain('href: "/admissions/imports"');
    expect(nav).toContain('label: "Imports"');
    expect(nav).toContain('key: "imports"');
    expect(nav).toContain("showIntegrations");
    expect(nav).toContain('group: "Operations"');
  });

  it("links leads workspace to bulk imports for lead-ops managers", () => {
    expect(leadsWorkspace).toContain("/admissions/imports");
    expect(leadsWorkspace).toContain("canManageLeadOps");
  });
});

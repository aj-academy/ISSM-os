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
const leadDeskSubnav = read("src/components/admissions/lead-desk-subnav.tsx");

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
    expect(workspace).toContain("uploadWithProgress");
    expect(workspace).toContain("/api/admissions/imports/preview");
    expect(workspace).toContain("inspectLeadImportFileLocally");
    expect(workspace).toContain("IMPORT_FILE_MAX_ROWS");
    expect(workspace).toContain("canManageLeadOps");
    expect(workspace).toContain("File");
    expect(workspace).toContain("Uploaded");
    expect(workspace).toContain("By");
    expect(workspace).toContain("Rows");
    expect(workspace).toContain("Status");
    expect(workspace).toContain("Drag & drop");
    expect(workspace).toContain("Column mapping");
    expect(workspace).toContain("Download Sample CSV");
    expect(workspace).not.toMatch(/dummy|mock data|fake lead/i);
  });

  it("makes missing college mappings explicit and shows the imported college and department in review", () => {
    expect(workspace).toContain('usedTargets.has("college_name")');
    expect(workspace).toContain('usedTargets.has("college_degree")');
    expect(workspace).toContain("Not mapped:");
    expect(workspace).toContain("These fields are optional.");
    expect(detail).toContain("College / Department");
    expect(detail).toContain("row.normalized_payload?.collegeName");
    expect(detail).toContain("row.normalized_payload?.collegeDegree");
    const service = read("src/server/services/admissions/lead-import.ts");
    expect(service).toContain('"College Name"');
    expect(service).toContain('"College Degree / Dept"');
    expect(service).toContain("sanitized.college_degree ?? normalized.collegeDegree");
  });

  it("exposes the FormData preview API for real upload progress", () => {
    const previewRoute = read("src/app/api/admissions/imports/preview/route.ts");
    expect(previewRoute).toContain("previewLeadImport");
    expect(previewRoute).toContain("formData");
    expect(previewRoute).toContain("maxDuration");
  });

  it("shows the row-level preview summary, confirm import, and rejected export", () => {
    expect(detail).toContain("confirmLeadImportAction");
    expect(detail).toContain("discardLeadImportOptionalFieldsAction");
    expect(detail).toContain("continueLeadImportAction");
    expect(detail).toContain("Download error rows");
    expect(detail).toContain("Download duplicate rows");
    expect(detail).toContain("/export?kind=invalid");
    expect(detail).toContain("/export?kind=duplicates");
    expect(detail).toContain("NEEDS_REVIEW");
    expect(detail).toContain("Optional values need review");
    expect(detail).toContain("Clear unresolved values");
    expect(detail).toContain("Record ${number(duplicates)} duplicates");
    expect(detail).toContain("duplicates > 0");
    expect(detail).toContain("Counsellor");
    expect(detail).toContain("canManageLeadOps");
    expect(detail).not.toMatch(/dummy|mock data|fake lead/i);
  });

  it("uses one five-step workflow and separates history from a new import", () => {
    const stepper = read("src/components/admissions/lead-import-stepper.tsx");
    expect(stepper).toContain('["Upload", "Map columns", "Settings", "Review", "Import results"]');
    expect(workspace).toContain("LeadImportStepper");
    expect(detail).toContain("LeadImportStepper");
    expect(workspace).toContain('view === "history"');
    expect(detail).toContain('rowUrl("imported")');
    expect(detail).toContain('rowUrl(card.filter)');
    expect(detail).toContain("/export?kind=review");
  });

  it("loads batch detail through the paged import RPC", () => {
    const service = read("src/server/services/admissions/lead-import.ts");
    expect(service).toContain("get_admission_lead_import_page");
    expect(service).toContain("delete_admission_lead_import_batches");
  });

  it("drains preview duplicates before finalize and continues under a multi-chunk budget", () => {
    const chunks = read("src/server/services/admissions/lead-import-chunks.ts");
    const service = read("src/server/services/admissions/lead-import.ts");
    expect(chunks).toContain("Drain every remaining preview-DUPLICATE");
    expect(chunks).toContain("processPreviewDuplicateRows");
    expect(service).toContain("CONTINUE_BUDGET_MS");
    expect(service).toContain("ROW_INSERT_CHUNK");
    expect(service).toContain("collectBoundedPages");
    expect(service).toContain("loadExistingLeadsByField");
    expect(service).toContain("DUPLICATE_LOOKUP_IN_CHUNK");
  });

  it("adds the Imports link to the Operations nav group for admins", () => {
    expect(nav).toContain('href: "/admissions/imports"');
    expect(nav).toContain('label: "Imports"');
    expect(nav).toContain('key: "imports"');
    expect(nav).toContain("showIntegrations");
    expect(nav).toContain('group: "Operations"');
  });

  it("links leads workspace to bulk imports for lead-ops managers", () => {
    expect(leadsWorkspace).toContain("LeadDeskSubnav");
    expect(leadsWorkspace).toContain("canManageLeadOps={canManageLeadOps}");
    expect(leadDeskSubnav).toContain('href: "/admissions/imports"');
    expect(leadDeskSubnav).toContain("show: canManageLeadOps");
    expect(leadDeskSubnav).toContain("Import leads");
  });
});

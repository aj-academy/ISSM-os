import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { toCsv, parseCsv } from "@/lib/imports/csv";
import {
  ADMISSION_LEAD_IMPORT_BATCH_STATUSES,
  ADMISSION_LEAD_IMPORT_ROW_STATUSES,
} from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

// The service file uses "server-only", which cannot be imported into the
// vitest (non-server-component) module graph, so we validate its contract
// via source inspection plus a behavioral check of the shared CSV helpers
// it relies on (matching the template headers it declares).
const service = read("src/server/services/admissions/lead-import.ts");
const actions = read("src/server/actions/admissions-lead-import.ts");

const FRIENDLY_TEMPLATE_HEADERS = [
  "Name",
  "Mobile Number",
  "Email",
  "College Name",
  "College Degree / Dept",
  "Programme",
  "Offering",
  "Lead Source",
  "Counsellor Email",
  "Enquiry Summary",
];

describe("admissions bulk lead import service", () => {
  it("declares the documented template headers and produces a parseable sample row via the shared CSV helper", () => {
    for (const header of FRIENDLY_TEMPLATE_HEADERS) {
      expect(service).toContain(`"${header}"`);
    }
    const csv = toCsv(FRIENDLY_TEMPLATE_HEADERS, [
      ["Ravi", "9361489738", "", "", "", "", "", "", "", ""],
    ]);
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Ravi");
    expect(rows[0].mobile_number).toBe("9361489738");
  });

  it("declares the documented import row and batch statuses", () => {
    expect(ADMISSION_LEAD_IMPORT_BATCH_STATUSES).toEqual([
      "PREVIEWED",
      "IMPORTING",
      "COMPLETED",
      "PARTIAL",
      "FAILED",
      "CANCELLED",
    ]);
    expect(ADMISSION_LEAD_IMPORT_ROW_STATUSES).toEqual([
      "VALID",
      "DUPLICATE",
      "NEEDS_REVIEW",
      "INVALID",
      "ACCEPTED",
      "SKIPPED",
    ]);
  });

  it("gates preview/confirm behind the lead-ops manager guard and reuses the shared file parser", () => {
    expect(service).toContain("requireAdmissionsBulkLeadImporter");
    expect(service).toContain("parseImportFile");
    expect(service).toContain('from "@/server/services/imports/parse-file"');
  });

  it("delegates college validation to Name + Mobile rules with optional NEEDS_REVIEW", () => {
    expect(service).toContain("validateLeadImportRow");
    expect(service).toContain("discardLeadImportOptionalWarnings");
    expect(service).toContain("LEAD_IMPORT_DEFAULT_SOURCE");
    const validation = read("src/lib/admissions/lead-import-validation.ts");
    expect(validation).toContain("Name is required.");
    expect(validation).toContain("Mobile number is required.");
    expect(validation).toContain("NEEDS_REVIEW");
    expect(validation).toContain("needs mapping");
    expect(validation).not.toContain("Last name is required.");
  });

  it("supports student_name / Name as a single full-name field", () => {
    expect(service).toContain("validateLeadImportRow");
    const validation = read("src/lib/admissions/lead-import-validation.ts");
    expect(validation).toContain("splitStudentName");
    expect(validation).toContain("student_name");
  });

  it("flags unknown programme/offering/counsellor as NEEDS_REVIEW, not INVALID", () => {
    expect(service).toContain("NEEDS_REVIEW");
    expect(service).toContain("discardLeadImportOptionalFields");
    const validation = read("src/lib/admissions/lead-import-validation.ts");
    expect(validation).toContain("needs mapping");
    expect(validation).toContain("Counsellor not found");
  });

  it("detects duplicates against existing open leads and within the same file, never auto-creating", () => {
    expect(service).toContain("existingLeadsByMobile");
    expect(service).toContain("existingLeadsByEmail");
    expect(service).toContain("seenMobiles");
    expect(service).toContain("seenEmails");
    expect(service).toContain("Duplicate of row");
    expect(service).not.toContain("CLOSED,NOT_INTERESTED");
    expect(service).toContain("OPEN_LEAD_STATUSES_EXCLUDED");
  });

  it("stores sanitized payloads only and never persists raw file bytes", () => {
    expect(service).toContain("sanitizeImportRaw");
    expect(service).toContain("sanitized_payload: sanitizeImportRaw(raw)");
    expect(service).not.toMatch(/file_bytes|raw_file_content/);
    expect(service).not.toContain("arrayBuffer()");
  });

  it("imports VALID rows via set-based chunk RPC and never hard-deletes leads", () => {
    const chunks = readFileSync("src/server/services/admissions/lead-import-chunks.ts", "utf8");
    expect(service).toContain("processLeadImportChunk");
    expect(chunks).toContain("admissions_bulk_import_process_valid_chunk");
    expect(chunks).toContain("processPreviewDuplicateRows");
    // Preview may clean orphan import_rows after a failed insert — never admission_leads.
    expect(service).not.toMatch(/admission_leads[\s\S]{0,120}\.delete\(/);
    expect(chunks).not.toMatch(/\.delete\(/);
    expect(service).toContain("ROW_INSERT_FAILED");
  });

  it("stages bounded chunks using a server client only after authenticated authorization", () => {
    const preview = service.slice(
      service.indexOf("export async function previewLeadImport("),
      service.indexOf("export async function discardLeadImportOptionalFields("),
    );
    expect(preview.indexOf("requireAdmissionsBulkLeadImporter()")).toBeLessThan(
      preview.indexOf("createServiceRoleClient()"),
    );
    expect(preview).toContain('loadExistingLeadsByField(supabase, institutionId');
    expect(preview).toContain('.select("id, scope_id, uploaded_by")');
    expect(preview).toContain("batch.uploaded_by !== ctx.session.user.id");
    expect(preview).toContain("scope_id: batch.scope_id");
    expect(preview).toContain("const ROW_INSERT_CHUNK = 1000");
    expect(preview).toContain('stagingClient.from("admission_lead_import_rows").insert(slice)');
    expect(preview).not.toContain("ROW_INSERT_CONCURRENCY");
    expect(preview).toContain('.update({ status: "FAILED", failure_message: "ROW_INSERT_FAILED" })');
    expect(preview).toContain('.eq("uploaded_by", ctx.session.user.id)');
    expect(preview).toContain('.is("confirmed_at", null)');
    expect(preview).not.toMatch(/\.delete\(/);
  });

  it("rejects incomplete previews before claiming the batch", () => {
    const confirm = service.slice(
      service.indexOf("export async function confirmLeadImport("),
      service.indexOf("async function reloadImportBatch("),
    );
    expect(confirm).toContain("requireAdmissionsBulkLeadImporter()");
    expect(confirm).toContain('.select("id", { count: "exact", head: true })');
    expect(confirm).toContain('.eq("batch_id", batch.id)');
    expect(confirm).toContain('.eq("institution_id", institutionId)');
    expect(confirm).toContain('.eq("scope_id", batch.scope_id)');
    expect(confirm).toContain("stagedCount !== Number(batch.total_rows)");
    expect(confirm.indexOf("stagedCount !== Number(batch.total_rows)")).toBeLessThan(
      confirm.indexOf('status: "IMPORTING"'),
    );
  });

  it("makes optional clearing an explicit preview-time choice and keeps the fast scope-bound path", () => {
    const route = read("src/app/api/admissions/imports/preview/route.ts");
    expect(route).toContain("body.discardOptionalWarnings === true");
    expect(route).toContain('formData.get("discardOptionalWarnings") === "true"');
    expect(service).toContain("applyLeadImportOptionalPolicy(initial, options.discardOptionalWarnings === true)");
    expect(service).toContain("__optionalWarningsCleared");
    expect(service).toContain("optional_warnings_cleared: optionalClearedCount");
  });

  it("authorizes filtered reads before accessing the exact batch scope and acknowledges large imports", () => {
    const page = service.slice(service.indexOf("export async function getLeadImportBatch("), service.indexOf("export async function deleteLeadImportBatches("));
    expect(page.indexOf('rpc("get_admission_lead_import_page"')).toBeLessThan(page.indexOf("createServiceRoleClient()"));
    expect(page).toContain("detail.batch.institution_id !== ctx.session.user.institution_id");
    expect(page).toContain('.eq("scope_id", detail.batch.scope_id)');
    expect(page).toContain('.eq("batch_id", input.batchId)');
    expect(service).toContain("if (readyRows + duplicateRows > 1_000)");
    const chunks = read("src/server/services/admissions/lead-import-chunks.ts");
    expect(chunks).toContain("DUPLICATE_ATTRIBUTION_CONCURRENCY = 4");
    expect(chunks).toContain("Promise.allSettled");
    expect(chunks).toContain("for (const row of group) await processDuplicateRow(row)");
  });

  it("does not build WhatsApp/email/finance integrations inside the import service", () => {
    for (const forbidden of [/whatsapp/i, /stripe/i, /razorpay/i]) {
      expect(service).not.toMatch(forbidden);
      expect(actions).not.toMatch(forbidden);
    }
  });

  it("wraps preview/confirm/export in safe server actions with FormData", () => {
    expect(actions).toContain("previewLeadImportAction");
    expect(actions).toContain("confirmLeadImportAction");
    expect(actions).toContain("deleteLeadImportBatchesAction");
    expect(actions).toContain("toSafeClientError");
    expect(actions).toContain("revalidatePath");
  });
});

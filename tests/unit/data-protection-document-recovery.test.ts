import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DOCUMENT_RECOVERY_QUARANTINE_BUCKET,
  canRestoreDocumentRecovery,
  checksumPrefix,
  documentRecoveryStatusLabel,
  isRpcMissingError,
  mapDocumentRecoveryRpcError,
  parseDocumentRecoveryRow,
  summarizeDocumentRecoveryStatuses,
} from "@/lib/data-protection/document-recovery";
import { TRASH_COVERAGE_CATALOG } from "@/lib/data-protection/trash-registry";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20261016190000_data_protection_document_recovery.sql");
const lib = read("src/lib/data-protection/document-recovery.ts");
const storage = read("src/server/services/data-protection/document-quarantine-storage.ts");
const service = read("src/server/services/data-protection/document-recovery.ts");
const action = read("src/server/actions/data-protection-documents.ts");
const admissionsAction = read("src/server/actions/admissions-documents.ts");
const admissionsService = read("src/server/services/admissions/application-documents.ts");
const page = read("src/app/(protected)/super-admin/data-protection/documents/page.tsx");
const ui = read("src/components/super-admin/data-protection-documents-workspace.tsx");
const panel = read("src/components/admissions/application-documents-panel.tsx");
const nav = read("src/lib/navigation/global-super-admin-links.ts");

describe("data protection document recovery contract (Phase 4)", () => {
  it("uses a private service-role-only quarantine bucket", () => {
    expect(DOCUMENT_RECOVERY_QUARANTINE_BUCKET).toBe("document-recovery-quarantine");
    expect(migration).toMatch(
      /'document-recovery-quarantine',\s*'document-recovery-quarantine',\s*false/,
    );
    expect(migration).toContain("drop policy if exists document_recovery_quarantine_select");
    expect(migration).not.toMatch(/create policy document_recovery_quarantine/);
  });

  it("restricts recovery rows to canonical GSA select and SECURITY DEFINER mutations", () => {
    expect(migration).toContain("is_canonical_global_super_admin()");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("DATA_PROTECTION_PROTECTED: only OTHER category");
    expect(migration).toContain("document_status not in ('UPLOADED', 'REJECTED')");
    expect(migration).not.toMatch(/delete\s+from\s+storage\.objects/i);
    expect(migration).toContain("set search_path = public");
    expect(migration).toContain(
      "only the initiator or GLOBAL_SUPER_ADMIN may mark failure",
    );
    expect(migration).toContain("ADMISSIONS_STAFF");
    expect(migration).toContain("length(btrim(coalesce(p_correlation_id, ''))) >= 8");
  });

  it("Gate A: mutating RPCs revoke EXECUTE from public/anon/authenticated (no PostgREST bypass)", () => {
    const mutating = [
      "data_protection_begin_document_quarantine",
      "data_protection_finalize_document_quarantine",
      "data_protection_finalize_document_restore",
      "data_protection_mark_document_recovery_failed",
    ];
    for (const name of mutating) {
      expect(migration).toMatch(
        new RegExp(
          `revoke all on function public\\.${name}[\\s\\S]*?from public, anon, authenticated`,
          "i",
        ),
      );
      expect(migration).not.toMatch(
        new RegExp(`grant execute on function public\\.${name}[\\s\\S]*?to authenticated`, "i"),
      );
    }
    expect(migration).toContain("Gate A lockdown");
    expect(migration).toContain("PHASE4_GATE_B_ACTIVATION.md");
  });

  it("storage service copies, verifies checksums, and never removes the original", () => {
    expect(storage).toContain('import "server-only"');
    expect(storage).toContain("createServiceRoleClient");
    expect(storage).toContain('createHash("sha256")');
    expect(storage).toContain("export async function copyAdmissionDocumentToQuarantine");
    expect(storage).toContain("export async function verifyQuarantineCopy");
    expect(storage).toContain("${input.institutionId}/recovery/${input.recoveryId}/${randomUUID()}");
    expect(storage).toContain("upsert: false");
    expect(storage).toContain("ORIGINAL_CHANGED");
    expect(storage).toContain("CHECKSUM_MISMATCH");
    expect(storage).not.toMatch(/\.remove\s*\(/);
    expect(storage).not.toMatch(/\.move\s*\(/);
    expect(service).not.toMatch(/\.remove\s*\(/);
    expect(service).not.toMatch(/storage\.from\([^)]*\)\.(remove|move)/);
  });

  it("service orders begin -> copy -> finalize and flags partial copies for reconciliation", () => {
    expect(service).toContain('import "server-only"');
    const begin = service.indexOf("data_protection_begin_document_quarantine");
    const copy = service.indexOf("copyAdmissionDocumentToQuarantine({");
    const finalize = service.indexOf("data_protection_finalize_document_quarantine");
    expect(begin).toBeGreaterThan(-1);
    expect(copy).toBeGreaterThan(begin);
    expect(finalize).toBeGreaterThan(copy);
    expect(service).toContain("data_protection_mark_document_recovery_failed");
    expect(service).toContain("data_protection_finalize_document_restore");
    expect(service).toContain("requireAdmissionsDocumentsUploader");
    expect(service).toContain("requireCanonicalGlobalSuperAdmin");
    expect(service).toContain("assertDocumentRecoveryEnabled");
    expect(service).toContain("mapDocumentRecoveryRpcError");
    expect(service).toContain("callDocumentRecoveryRpc");
    expect(service).not.toMatch(
      /createAuthenticatedServerClient\(\)[\s\S]{0,120}\.rpc\(\s*["']data_protection_/,
    );
    expect(service).toContain(".from(TABLE)");
    expect(service).toContain("institutions ( id, name )");
  });

  it("restore verifies the quarantine copy and original before finalize", () => {
    const verify = service.indexOf("verifyQuarantineCopy({");
    const original = service.indexOf("ensureOriginalObjectMatches({");
    const finalize = service.indexOf("data_protection_finalize_document_restore");
    expect(verify).toBeGreaterThan(-1);
    expect(original).toBeGreaterThan(verify);
    expect(finalize).toBeGreaterThan(original);
    expect(service).toContain("confirmDocumentId");
  });

  it("GSA actions are thin wrappers over the service with safe errors", () => {
    expect(action).toContain('"use server"');
    expect(action).toContain("listDocumentRecoveryAction");
    expect(action).toContain("previewDocumentRestoreAction");
    expect(action).toContain("restoreDocumentRecoveryAction");
    expect(action).toContain("toSafeClientError");
    expect(action).not.toMatch(/delete|purge/i);
  });

  it("admissions quarantine action and service wrapper exist and hide quarantined docs", () => {
    expect(admissionsAction).toContain("quarantineApplicationDocumentAction");
    expect(admissionsAction).toContain("quarantineAdmissionApplicationDocument");
    expect(admissionsService).toContain(
      "export async function quarantineAdmissionApplicationDocument",
    );
    expect(admissionsService).toContain("!doc.quarantined_at");
    expect(admissionsService).toContain("v.is_current && !v.quarantined_at");
    const secureUrl = admissionsService.slice(
      admissionsService.indexOf("export async function getSecureDocumentUrl"),
    );
    expect(secureUrl.indexOf("row.quarantined_at")).toBeGreaterThan(-1);
    expect(secureUrl.indexOf("row.quarantined_at")).toBeLessThan(
      secureUrl.indexOf("createSignedUrl"),
    );
  });

  it("GSA page and workspace use shared Data Protection UI and expose no permanent delete", () => {
    expect(page).toContain("guardCanonicalGlobalSuperAdminRoute");
    expect(page).toContain("GlobalSuperAdminPageShell");
    expect(page).toContain('sidebarCurrent="data-protection-documents"');
    expect(ui).toContain("DataProtectionSummaryStrip");
    expect(ui).toContain("DataProtectionToolbar");
    expect(ui).toContain("Apply");
    expect(ui).toContain("Reset");
    expect(ui).toContain("Clear All");
    expect(ui).toContain("previewDocumentRestoreAction");
    expect(ui).toContain("restoreDocumentRecoveryAction");
    expect(ui).toContain("var(--issm-");
    expect(ui).not.toMatch(/>\s*(Permanently delete|Delete permanently|Purge( now)?|Delete)\s*</i);
    expect(ui).not.toMatch(/purgeDocument|deleteDocument|\.remove\(/);
    expect(ui).not.toMatch(/createSignedUrl|signedUrl/);
  });

  it("staff panel offers quarantine only for OTHER UPLOADED/REJECTED documents with canUpload", () => {
    expect(panel).toContain("quarantineApplicationDocumentAction");
    expect(panel).toContain('item.document_type_category === "OTHER"');
    expect(panel).toContain('current.document_status === "UPLOADED"');
    expect(panel).toContain('current.document_status === "REJECTED"');
    expect(panel).toContain("documentRecoveryEnabled &&");
    expect(panel).toContain("canUpload &&");
    expect(panel).toContain("useIssmConfirm");
    expect(panel).toContain('name="reason"');
    expect(panel).not.toMatch(/>\s*(Permanently delete|Delete permanently|Purge( now)?|Delete)\s*</i);
  });

  it("registers navigation and trash coverage for OTHER documents only", () => {
    expect(nav).toContain('key: "data-protection-documents"');
    expect(nav).toContain('href: "/super-admin/data-protection/documents"');
    expect(nav).toContain('group: "Data Protection"');
    const recoverable = TRASH_COVERAGE_CATALOG.filter(
      (row) => row.module === "DOCUMENTS" && row.status === "RECOVERABLE",
    );
    expect(recoverable.map((row) => row.entityType)).toEqual(["ADMISSIONS_APPLICATION_DOCUMENT"]);
    expect(
      TRASH_COVERAGE_CATALOG.filter((row) => row.module === "DOCUMENTS").some(
        (row) => row.status === "PROTECTED",
      ),
    ).toBe(true);
    expect(
      TRASH_COVERAGE_CATALOG.find((row) => row.entityType === "STORAGE_OBJECT")?.status,
    ).toBe("UNSUPPORTED");
  });

  it("lib parsers and helpers behave safely", () => {
    expect(lib).toContain("DOCUMENT_RECOVERY_QUARANTINE_BUCKET");
    expect(mapDocumentRecoveryRpcError({ message: "DATA_PROTECTION_FORBIDDEN: x" }).code).toBe(
      "FORBIDDEN",
    );
    expect(mapDocumentRecoveryRpcError({ message: "DATA_PROTECTION_NOT_FOUND: x" }).code).toBe(
      "NOT_FOUND",
    );
    expect(
      mapDocumentRecoveryRpcError({
        message: "DATA_PROTECTION_PROTECTED: only OTHER category documents may be quarantined",
      }),
    ).toEqual({
      code: "VALIDATION_ERROR",
      message: "only OTHER category documents may be quarantined",
    });
    expect(
      mapDocumentRecoveryRpcError({ message: "DATA_PROTECTION_CONFLICT: destination occupied" }).code,
    ).toBe("CONFLICT");
    expect(mapDocumentRecoveryRpcError({ message: "relation secret_table does not exist" })).toEqual({
      code: "INTERNAL_ERROR",
      message: "Something went wrong. Please try again.",
    });
    expect(isRpcMissingError({ code: "PGRST202" })).toBe(true);
    expect(isRpcMissingError({ code: "23505" })).toBe(false);
    expect(checksumPrefix("a".repeat(64))).toBe("a".repeat(12));
    expect(canRestoreDocumentRecovery("QUARANTINED", true)).toBe(true);
    expect(canRestoreDocumentRecovery("QUARANTINED", false)).toBe(false);
    expect(canRestoreDocumentRecovery("RESTORED", true)).toBe(false);
    expect(canRestoreDocumentRecovery("FAILED", true)).toBe(false);
    expect(documentRecoveryStatusLabel("NEEDS_RECONCILIATION")).toBe("Needs reconciliation");
  });

  it("parses recovery rows without leaking object paths", () => {
    const item = parseDocumentRecoveryRow(
      {
        id: "11111111-1111-4111-8111-111111111111",
        institution_id: "22222222-2222-4222-8222-222222222222",
        original_document_id: "33333333-3333-4333-8333-333333333333",
        operation_status: "QUARANTINED",
        eligibility: "ELIGIBLE",
        quarantine_reason: "Duplicate upload by mistake",
        initiated_by: "44444444-4444-4444-8444-444444444444",
        initiated_at: "2026-10-16T10:00:00Z",
        original_object_path: "inst/applications/secret/path.pdf",
        recovery_object_path: "inst/recovery/rec/uuid",
        content_checksum_sha256: "b".repeat(64),
        file_size_bytes: "2048",
      },
      { institutionName: "ISSM", originalFileName: "doc.pdf" },
    );
    expect(item?.canRestore).toBe(true);
    expect(item?.fileSizeBytes).toBe(2048);
    expect(item?.checksumPrefix).toBe("b".repeat(12));
    expect(JSON.stringify(item)).not.toContain("secret/path");
    expect(JSON.stringify(item)).not.toContain("recovery/rec");
    expect(parseDocumentRecoveryRow({ id: "x", operation_status: "BOGUS" })).toBeNull();
  });

  it("summarizes statuses into the summary strip buckets", () => {
    expect(
      summarizeDocumentRecoveryStatuses([
        "QUARANTINED",
        "QUARANTINED",
        "RESTORED",
        "COPYING",
        "FAILED",
        "NEEDS_RECONCILIATION",
        "bogus",
        null,
      ]),
    ).toEqual({ total: 6, quarantined: 2, restored: 1, inProgress: 1, needsAttention: 2 });
  });
});

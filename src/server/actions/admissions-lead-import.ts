"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { ImportColumnMapping } from "@/lib/admissions/import-column-mapping";
import { requireAdmissionsImportHistoryAdmin } from "@/server/authz/admissions";
import {
  confirmLeadImport,
  continueLeadImport,
  deleteLeadImportBatches,
  discardLeadImportOptionalFields,
  inspectLeadImportFile,
  previewLeadImport,
} from "@/server/services/admissions/lead-import";
import type {
  AdmissionLeadImportAssignmentStrategy,
  AdmissionLeadImportBatch,
  AdmissionLeadSource,
} from "@/types/admissions";

export type AdmissionsLeadImportActionResult =
  | { ok: true; message: string; batchId?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export type AdmissionsLeadImportInspectResult =
  | {
      ok: true;
      headers: string[];
      suggestedMapping: ImportColumnMapping;
      sampleRows: Record<string, string>[];
    }
  | { ok: false; message: string };

const IMPORTS_PATH = "/admissions/imports";
const LEADS_PATH = "/admissions/leads";

function revalidateImportPaths(batchId?: string) {
  revalidatePath(IMPORTS_PATH);
  revalidatePath(LEADS_PATH);
  revalidatePath("/admissions/dashboard");
  if (batchId) revalidatePath(`${IMPORTS_PATH}/${batchId}`);
}

export async function inspectLeadImportFileAction(
  formData: FormData,
): Promise<AdmissionsLeadImportInspectResult> {
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, message: "Choose a CSV, XLS, or XLSX file to upload." };
    }
    const inspected = await inspectLeadImportFile(file);
    return {
      ok: true,
      headers: inspected.headers,
      suggestedMapping: inspected.suggestedMapping,
      sampleRows: inspected.rows.slice(0, 3),
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function previewLeadImportAction(
  formData: FormData,
): Promise<AdmissionsLeadImportActionResult> {
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, message: "Choose a CSV, XLS, or XLSX file to upload." };
    }
    const fixedSourceRaw = formData.get("fixedSource");
    const fixedSource =
      typeof fixedSourceRaw === "string" && fixedSourceRaw.length > 0
        ? (fixedSourceRaw as AdmissionLeadSource)
        : null;
    const assignmentStrategyRaw = String(formData.get("assignmentStrategy") ?? "UNASSIGNED");
    const assignmentStrategy = (
      ["UNASSIGNED", "FIXED_STAFF", "COUNSELLOR_COLUMN"].includes(assignmentStrategyRaw)
        ? assignmentStrategyRaw
        : "UNASSIGNED"
    ) as AdmissionLeadImportAssignmentStrategy;
    const fixedAssigneeUserId = String(formData.get("fixedAssigneeUserId") ?? "").trim() || null;
    const mappingRaw = String(formData.get("columnMappingJson") ?? "").trim();
    let columnMapping: ImportColumnMapping | null = null;
    if (mappingRaw) {
      columnMapping = JSON.parse(mappingRaw) as ImportColumnMapping;
    }

    const summary = await previewLeadImport(file, {
      fixedSource,
      columnMapping,
      assignmentStrategy,
      fixedAssigneeUserId,
      discardOptionalWarnings: formData.get("discardOptionalWarnings") === "true",
    });
    revalidateImportPaths(summary.batchId);
    const needsReview =
      summary.needsReviewRows > 0 ? `, ${summary.needsReviewRows} need review` : "";
    return {
      ok: true,
      message: `Previewed ${summary.totalRows} row(s): ${summary.validRows} ready, ${summary.duplicateRows} duplicates${needsReview}, ${summary.invalidRows} invalid.`,
      batchId: summary.batchId,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead import preview action failed", {
        message: error instanceof Error ? error.message : String(error),
      });
    }
    // Surface validation/conflict messages; keep internal opaque.
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

function importProgressMessage(batch: AdmissionLeadImportBatch) {
  if (batch.status === "IMPORTING") {
    const done = Number(batch.processed_rows ?? 0);
    const total = Number(batch.valid_rows ?? 0);
    if (done <= 0) {
      return "Import started. Processing the first rows — this page will update as leads are created.";
    }
    return `Import in progress: ${done} of ${total} valid row(s) processed so far.`;
  }
  if (batch.status === "PARTIAL") {
    return `Imported ${batch.accepted_rows} of ${batch.valid_rows} valid lead(s); ${batch.failed_rows} row(s) failed.`;
  }
  if (batch.status === "FAILED") {
    return "Import failed for every row. Review the row-level results.";
  }
  if (batch.status === "COMPLETED") {
    return `Import complete: ${batch.accepted_rows} lead(s) created.`;
  }
  return `Imported ${batch.accepted_rows} of ${batch.valid_rows} valid lead(s).`;
}

export async function confirmLeadImportAction(
  formData: FormData,
): Promise<AdmissionsLeadImportActionResult> {
  const batchId = String(formData.get("batchId") ?? "");
  try {
    const batch = await confirmLeadImport({ batchId });
    revalidateImportPaths(batch.id);
    return { ok: true, message: importProgressMessage(batch), batchId: batch.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead import confirm action failed", {
        batchId,
        message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
      });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function discardLeadImportOptionalFieldsAction(
  formData: FormData,
): Promise<AdmissionsLeadImportActionResult> {
  const batchId = String(formData.get("batchId") ?? "");
  try {
    const result = await discardLeadImportOptionalFields({ batchId });
    revalidateImportPaths(result.batchId);
    return {
      ok: true,
      message: `Optional fields discarded on ${result.resolvedRows} row(s). ${result.validRows} lead(s) ready to import.`,
      batchId: result.batchId,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead import discard optionals failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function continueLeadImportAction(
  formData: FormData,
): Promise<AdmissionsLeadImportActionResult> {
  const batchId = String(formData.get("batchId") ?? "");
  try {
    const batch = await continueLeadImport({ batchId });
    revalidateImportPaths(batch.id);
    return { ok: true, message: importProgressMessage(batch), batchId: batch.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead import continue action failed", {
        batchId,
        message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
      });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function deleteLeadImportBatchesAction(
  formData: FormData,
): Promise<AdmissionsLeadImportActionResult> {
  try {
    await requireAdmissionsImportHistoryAdmin();
    const count = await deleteLeadImportBatches({
      batchIds: formData.getAll("batchIds"),
      reason: formData.get("reason"),
      confirmed: formData.get("confirmed") === "yes",
    });
    revalidateImportPaths();
    revalidatePath(`${IMPORTS_PATH}/[batchId]`, "page");
    return { ok: true, message: count === 1 ? "Import batch deleted." : `${count} import batches deleted.` };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions import history deletion failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

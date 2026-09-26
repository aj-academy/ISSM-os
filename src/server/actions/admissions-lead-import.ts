"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  confirmLeadImport,
  exportLeadImportRejectedCsv,
  previewLeadImport,
} from "@/server/services/admissions/lead-import";
import type { AdmissionLeadSource } from "@/types/admissions";

export type AdmissionsLeadImportActionResult =
  | { ok: true; message: string; batchId?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const IMPORTS_PATH = "/admissions/imports";
const LEADS_PATH = "/admissions/leads";

function revalidateImportPaths(batchId?: string) {
  revalidatePath(IMPORTS_PATH);
  revalidatePath(LEADS_PATH);
  revalidatePath("/admissions/dashboard");
  if (batchId) revalidatePath(`${IMPORTS_PATH}/${batchId}`);
}

export async function previewLeadImportAction(
  formData: FormData,
): Promise<AdmissionsLeadImportActionResult> {
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, message: "Choose a CSV or XLSX file to upload." };
    }
    const fixedSourceRaw = formData.get("fixedSource");
    const fixedSource =
      typeof fixedSourceRaw === "string" && fixedSourceRaw.length > 0
        ? (fixedSourceRaw as AdmissionLeadSource)
        : null;

    const summary = await previewLeadImport(file, { fixedSource });
    revalidateImportPaths(summary.batchId);
    return {
      ok: true,
      message: `Previewed ${summary.totalRows} row(s): ${summary.validRows} valid, ${summary.duplicateRows} duplicate, ${summary.invalidRows} invalid.`,
      batchId: summary.batchId,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead import preview action failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function confirmLeadImportAction(
  formData: FormData,
): Promise<AdmissionsLeadImportActionResult> {
  const batchId = String(formData.get("batchId") ?? "");
  try {
    const batch = await confirmLeadImport({ batchId });
    revalidateImportPaths(batch.id);
    return {
      ok: true,
      message: `Imported ${batch.accepted_rows} of ${batch.valid_rows} valid lead(s).`,
      batchId: batch.id,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead import confirm action failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function exportLeadImportRejectedCsvAction(
  formData: FormData,
): Promise<
  | { ok: true; csv: string; filename: string }
  | { ok: false; message: string }
> {
  const batchId = String(formData.get("batchId") ?? "");
  try {
    const csv = await exportLeadImportRejectedCsv(batchId);
    return { ok: true, csv, filename: `lead-import-rejected-${batchId.slice(0, 8)}.csv` };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead import export action failed");
    }
    return { ok: false, message: safe.message };
  }
}

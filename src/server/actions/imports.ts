"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { confirmImportJob } from "@/server/services/imports/confirm";
import { createImportPreview } from "@/server/services/imports/jobs";
import type { ImportJobType } from "@/types/people";

export type ImportActionResult =
  | { ok: true; message: string; jobId?: string; remaining?: number }
  | { ok: false; message: string };

function pathFor(type: ImportJobType) {
  return type === "STUDENT" ? "/academics/super-admin/students/import" : "/academics/super-admin/faculty/import";
}

export async function previewImportAction(formData: FormData): Promise<ImportActionResult> {
  const type = String(formData.get("type")) as ImportJobType;
  const file = formData.get("file");
  if (type !== "STUDENT" && type !== "FACULTY") {
    return { ok: false, message: "Invalid import type." };
  }
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: "Choose a CSV or XLSX file." };
  }
  try {
    const result = await createImportPreview(type, file);
    revalidatePath(pathFor(type));
    return { ok: true, message: "Preview ready.", jobId: result.job.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Import preview failed", { type });
    }
    return { ok: false, message: safe.message };
  }
}

export async function confirmImportAction(formData: FormData): Promise<ImportActionResult> {
  const jobId = String(formData.get("jobId") ?? "");
  const type = String(formData.get("type")) as ImportJobType;
  try {
    const result = await confirmImportJob(jobId);
    revalidatePath(pathFor(type));
    const remaining = Number(result.remaining ?? 0);
    if (remaining > 0) {
      return {
        ok: true,
        message: `Imported a batch. ${remaining} valid row(s) remaining.`,
        jobId,
        remaining,
      };
    }
    return { ok: true, message: "Import finished.", jobId, remaining: 0 };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Import confirm failed", { jobId });
    }
    return { ok: false, message: safe.message };
  }
}

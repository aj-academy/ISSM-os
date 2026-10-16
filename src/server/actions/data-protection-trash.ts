"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { LeadRestorePreview } from "@/lib/data-protection/lead-restore";
import {
  previewCentralizedTrashRestore,
  restoreCentralizedTrashRecord,
} from "@/server/services/data-protection/centralized-trash";

export type DataProtectionTrashActionResult =
  | { ok: true; preview: LeadRestorePreview }
  | { ok: false; message: string; code?: string };

const TRASH_PATH = "/super-admin/data-protection/trash";

export async function previewCentralizedTrashRestoreAction(input: {
  entityType: string;
  recordId: string;
}): Promise<DataProtectionTrashActionResult> {
  try {
    const preview = await previewCentralizedTrashRestore(input);
    return { ok: true, preview };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Centralized trash preview action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function restoreCentralizedTrashRecordAction(input: {
  entityType: string;
  recordId: string;
  confirmReference: string;
  requestId: string;
}): Promise<DataProtectionTrashActionResult> {
  try {
    const preview = await restoreCentralizedTrashRecord(input);
    revalidatePath(TRASH_PATH);
    revalidatePath("/super-admin/deleted-leads");
    revalidatePath("/admissions/leads");
    revalidatePath("/admissions/dashboard");
    revalidatePath("/admissions/work");
    revalidatePath("/admissions/calls");
    return { ok: true, preview };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Centralized trash restore action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

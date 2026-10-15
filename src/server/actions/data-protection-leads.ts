"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { LeadRestorePreview } from "@/lib/data-protection/lead-restore";
import {
  previewAdmissionLeadRestore,
  restoreAdmissionDeletedLead,
} from "@/server/services/data-protection/lead-restore";

export type DataProtectionLeadActionResult =
  | { ok: true; preview: LeadRestorePreview }
  | { ok: false; message: string; code?: string };

const TRASH_PATH = "/super-admin/data-protection/trash";

export async function previewAdmissionLeadRestoreAction(
  leadId: string,
): Promise<DataProtectionLeadActionResult> {
  try {
    const preview = await previewAdmissionLeadRestore(leadId);
    return { ok: true, preview };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Lead restore preview action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

export async function restoreAdmissionLeadAction(input: {
  leadId: string;
  confirmLeadNumber: string;
  requestId: string;
}): Promise<DataProtectionLeadActionResult> {
  try {
    const preview = await restoreAdmissionDeletedLead(input);
    revalidatePath(TRASH_PATH);
    revalidatePath("/super-admin/deleted-leads");
    revalidatePath("/admissions/leads");
    return { ok: true, preview };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Lead restore action failed");
    }
    return { ok: false, message: safe.message, code: safe.code };
  }
}

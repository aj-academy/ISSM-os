"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { applyAdmissionStageException } from "@/server/services/admissions/stage-administration";

export type AdmissionsStageActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export async function applyAdmissionStageExceptionAction(
  formData: FormData,
): Promise<AdmissionsStageActionResult> {
  const applicationId = String(formData.get("applicationId") ?? "");
  try {
    await applyAdmissionStageException(
      admissionsFormPayload(formData),
      String(formData.get("institutionId") ?? ""),
    );
    if (applicationId) revalidatePath(`/admissions/applications/${applicationId}`);
    revalidatePath("/admissions/applications");
    revalidatePath("/admissions");
    return { ok: true, message: "Stage exception recorded. Evidence records were not changed." };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions stage exception failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

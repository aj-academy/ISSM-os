"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  completeR1AndMoveToR2,
  markR1NotRequired,
} from "@/server/services/admissions/r1-progression";

export type AdmissionsR1ActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

async function run(
  label: string,
  work: () => Promise<unknown>,
  applicationId: string,
): Promise<AdmissionsR1ActionResult> {
  try {
    await work();
    if (applicationId) revalidatePath(`/admissions/applications/${applicationId}`);
    revalidatePath("/admissions/applications");
    return { ok: true, message: label };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions R1 progression action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function completeR1AndMoveToR2Action(formData: FormData) {
  const applicationId = String(formData.get("applicationId") ?? "");
  return run(
    "R1 completed. R2 Personal Interview is now the current round.",
    () =>
      completeR1AndMoveToR2(
        admissionsFormPayload(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    applicationId,
  );
}

export async function markR1NotRequiredAction(formData: FormData) {
  const applicationId = String(formData.get("applicationId") ?? "");
  return run(
    "R1 marked not required. The journey can continue at R2.",
    () =>
      markR1NotRequired(
        admissionsFormPayload(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    applicationId,
  );
}

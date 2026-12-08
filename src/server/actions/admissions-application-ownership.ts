"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { assignApplicationOwner } from "@/server/services/admissions/applications";

export type ApplicationOwnershipActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export async function assignApplicationOwnerAction(
  formData: FormData,
): Promise<ApplicationOwnershipActionResult> {
  try {
    const payload = admissionsFormPayload(formData);
    const result = await assignApplicationOwner(payload);
    revalidatePath("/admissions/applications");
    revalidatePath(`/admissions/applications/${result.id}`);
    revalidatePath("/admissions/dashboard");
    return { ok: true, message: "Application ownership updated.", id: result.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Application ownership assignment failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

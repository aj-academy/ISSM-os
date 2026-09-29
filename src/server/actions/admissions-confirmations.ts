"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  cancelAdmissionConfirmation,
  confirmAdmission,
} from "@/server/services/admissions/admission-confirmations";

export type AdmissionsConfirmationActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  paths: string[] = [],
): Promise<AdmissionsConfirmationActionResult> {
  try {
    const result = await work();
    for (const path of paths) revalidatePath(path);
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    return { ok: true, message: label, id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions confirmation action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

function confirmationPaths(formData: FormData) {
  const paths = ["/admissions/confirmed"];
  const applicationId = String(formData.get("applicationId") ?? "");
  if (applicationId) {
    paths.push(`/admissions/applications/${applicationId}`);
  }
  const confirmationId = String(formData.get("id") ?? formData.get("confirmationId") ?? "");
  if (confirmationId && !confirmationId.startsWith("ready:")) {
    paths.push(`/admissions/confirmed/${confirmationId}`);
    paths.push(`/admissions/confirmed/${confirmationId}/letter`);
  }
  return paths;
}

export async function confirmAdmissionAction(formData: FormData) {
  return run(
    "Admission confirmed.",
    () => confirmAdmission(formObject(formData), String(formData.get("institutionId") ?? "")),
    confirmationPaths(formData),
  );
}

export async function cancelAdmissionConfirmationAction(formData: FormData) {
  return run(
    "Admission confirmation cancelled.",
    () =>
      cancelAdmissionConfirmation(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    confirmationPaths(formData),
  );
}

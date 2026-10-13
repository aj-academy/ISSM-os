"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { upsertOfferingAcademicMapping, loadMappingCampus } from "@/server/services/admissions/academic-handover-mapping";
import {
  handoverConfirmedAdmission,
  resolveHandoverReview,
  retryStudentHandover,
} from "@/server/services/admissions/student-handover";

export type AdmissionsStudentHandoverActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  paths: string[] = [],
): Promise<AdmissionsStudentHandoverActionResult> {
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
      logger.error("Admissions student handover action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

function handoverPaths(formData: FormData) {
  const paths = ["/admissions/confirmed", "/admissions/settings"];
  const applicationId = String(formData.get("applicationId") ?? "");
  if (applicationId) {
    paths.push(`/admissions/applications/${applicationId}`);
  }
  const confirmationId = String(formData.get("confirmationId") ?? "");
  if (confirmationId) {
    paths.push(`/admissions/confirmed/${confirmationId}`);
  }
  return paths;
}

export async function handoverConfirmedAdmissionAction(formData: FormData) {
  return run(
    "Student handover completed.",
    () =>
      handoverConfirmedAdmission(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    handoverPaths(formData),
  );
}

export async function retryStudentHandoverAction(formData: FormData) {
  return run(
    "Student handover retry completed.",
    () =>
      retryStudentHandover(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    handoverPaths(formData),
  );
}

export async function resolveHandoverReviewAction(
  formData: FormData,
): Promise<AdmissionsStudentHandoverActionResult> {
  try {
    const result = await resolveHandoverReview({
      confirmationId: String(formData.get("confirmationId") ?? ""),
      reason: String(formData.get("reason") ?? ""),
    });
    for (const path of handoverPaths(formData)) revalidatePath(path);
    if (result.outcome === "STILL_BLOCKED") {
      return {
        ok: false,
        message: `Identity is still blocked (${result.identityStatus}). ${result.message} Your note was recorded in handover history.`,
      };
    }
    return { ok: true, message: "Review recorded. The handover can now be retried." };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions student handover action failed", { label: "review" });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function loadMappingCampusAction(): Promise<
  | { ok: true; id: string; name: string; code: string }
  | { ok: false; message: string }
> {
  try {
    const campus = await loadMappingCampus();
    return { ok: true, id: campus.id, name: campus.name, code: campus.code };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function upsertOfferingAcademicMappingAction(formData: FormData) {
  return run(
    "Academic handover mapping saved.",
    () =>
      upsertOfferingAcademicMapping(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    ["/admissions/settings", "/admissions/confirmed"],
  );
}

"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import {
  setApplicationAwardingUniversity,
  upsertAwardingUniversity,
  upsertOfferingUniversity,
} from "@/server/services/admissions/awarding-universities";

export type AdmissionsAwardingUniversityActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

async function run(
  label: string,
  work: () => Promise<unknown>,
): Promise<AdmissionsAwardingUniversityActionResult> {
  try {
    await work();
    revalidatePath("/admissions/settings");
    revalidatePath("/admissions/applications");
    revalidatePath("/admissions/leads");
    return { ok: true, message: label };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function upsertAwardingUniversityAction(formData: FormData) {
  const payload = admissionsFormPayload(formData);
  return run("Awarding university saved.", () =>
    upsertAwardingUniversity(payload, String(formData.get("institutionId") ?? "")),
  );
}

export async function upsertOfferingUniversityAction(formData: FormData) {
  const payload = admissionsFormPayload(formData);
  return run("Offering awarding university mapping saved.", () =>
    upsertOfferingUniversity(payload, String(formData.get("institutionId") ?? "")),
  );
}

export async function setApplicationAwardingUniversityAction(formData: FormData) {
  const payload = admissionsFormPayload(formData);
  const applicationId = String(formData.get("applicationId") ?? "");
  try {
    await setApplicationAwardingUniversity(
      payload,
      String(formData.get("institutionId") ?? ""),
    );
    revalidatePath("/admissions/applications");
    if (applicationId) revalidatePath(`/admissions/applications/${applicationId}`);
    return { ok: true as const, message: "Awarding university updated." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

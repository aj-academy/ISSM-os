"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { saveCounsellorDiscussion } from "@/server/services/admissions/counsellor-discussions";
import { saveFeeDiscussion } from "@/server/services/admissions/fee-discussions";

export type AdmissionsDiscussionActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  const payload = admissionsFormPayload(formData);
  const completeRaw = formData.get("complete");
  return {
    ...payload,
    complete: completeRaw === "true" || completeRaw === "1" || completeRaw === "on",
  };
}

async function run(
  label: string,
  work: () => Promise<{ id?: string }>,
  paths: string[],
): Promise<AdmissionsDiscussionActionResult> {
  try {
    const result = await work();
    for (const path of paths) revalidatePath(path);
    return { ok: true, message: label, id: result.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions discussion action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

function appPath(formData: FormData) {
  const applicationId = String(formData.get("applicationId") ?? "");
  return applicationId ? [`/admissions/applications/${applicationId}`] : [];
}

export async function saveCounsellorDiscussionAction(formData: FormData) {
  const complete = formObject(formData).complete;
  return run(
    complete ? "Counsellor discussion completed." : "Counsellor discussion saved.",
    () =>
      saveCounsellorDiscussion(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    appPath(formData),
  );
}

export async function saveFeeDiscussionAction(formData: FormData) {
  const complete = formObject(formData).complete;
  return run(
    complete ? "Fee discussion completed." : "Fee discussion saved.",
    () =>
      saveFeeDiscussion(formObject(formData), String(formData.get("institutionId") ?? "")),
    appPath(formData),
  );
}

"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  createAdmissionCycle,
  createAdmissionIntake,
  createAdmissionProgramOffering,
  setAdmissionCycleStatus,
  setAdmissionIntakeStatus,
  setAdmissionProgramOfferingStatus,
  updateAdmissionCycle,
  updateAdmissionIntake,
  updateAdmissionProgramOffering,
} from "@/server/services/admissions/masters";

export type AdmissionsMastersActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const SETTINGS_PATH = "/admissions/settings";

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

async function run(
  label: string,
  work: () => Promise<unknown>,
): Promise<AdmissionsMastersActionResult> {
  try {
    await work();
    revalidatePath(SETTINGS_PATH);
    revalidatePath("/admissions/dashboard");
    return { ok: true, message: label };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions masters action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createAdmissionCycleAction(formData: FormData) {
  return run("Admission cycle created.", () =>
    createAdmissionCycle(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateAdmissionCycleAction(formData: FormData) {
  return run("Admission cycle updated.", () =>
    updateAdmissionCycle(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setAdmissionCycleStatusAction(formData: FormData) {
  return run("Admission cycle status updated.", () =>
    setAdmissionCycleStatus(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function createAdmissionIntakeAction(formData: FormData) {
  return run("Admission intake created.", () =>
    createAdmissionIntake(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateAdmissionIntakeAction(formData: FormData) {
  return run("Admission intake updated.", () =>
    updateAdmissionIntake(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setAdmissionIntakeStatusAction(formData: FormData) {
  return run("Admission intake status updated.", () =>
    setAdmissionIntakeStatus(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function createAdmissionProgramOfferingAction(formData: FormData) {
  return run("Programme offering created.", () =>
    createAdmissionProgramOffering(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateAdmissionProgramOfferingAction(formData: FormData) {
  return run("Programme offering updated.", () =>
    updateAdmissionProgramOffering(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setAdmissionProgramOfferingStatusAction(formData: FormData) {
  return run("Programme offering status updated.", () =>
    setAdmissionProgramOfferingStatus(
      formObject(formData),
      String(formData.get("institutionId") ?? ""),
    ),
  );
}

"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  archiveApplicant,
  createApplicant,
  searchApplicants,
  updateApplicant,
} from "@/server/services/admissions/applicants";
import {
  cancelApplication,
  createApplication,
  submitApplication,
  updateDraftApplication,
} from "@/server/services/admissions/applications";

export type AdmissionsCrmActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const APPLICATIONS_PATH = "/admissions/applications";

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  extraPaths: string[] = [],
): Promise<AdmissionsCrmActionResult> {
  try {
    const result = await work();
    revalidatePath(APPLICATIONS_PATH);
    revalidatePath("/admissions/dashboard");
    for (const path of extraPaths) {
      revalidatePath(path);
    }
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    return { ok: true, message: label, id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions CRM action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

/** Identity lookup for the New Application form. Institution-scoped via the caller session. */
export async function searchApplicantsAction(search: string) {
  try {
    const term = search.trim().slice(0, 80);
    if (term.length < 3) return { ok: true as const, rows: [] };
    const result = await searchApplicants({
      search: term,
      status: "ACTIVE",
      page: 1,
      pageSize: 5,
    });
    return { ok: true as const, rows: result.rows };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message, rows: [] as never[] };
  }
}

export async function createApplicantAction(formData: FormData) {
  return run("Applicant created.", () =>
    createApplicant(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateApplicantAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  return run(
    "Applicant updated.",
    () => updateApplicant(formObject(formData), String(formData.get("institutionId") ?? "")),
    id ? [`/admissions/applicants/${id}`] : [],
  );
}

export async function archiveApplicantAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  return run(
    "Applicant archived.",
    () => archiveApplicant(formObject(formData), String(formData.get("institutionId") ?? "")),
    id ? [`/admissions/applicants/${id}`] : [],
  );
}

export async function createApplicationAction(formData: FormData) {
  return run("Draft application created.", async () => {
    const row = await createApplication(
      formObject(formData),
      String(formData.get("institutionId") ?? ""),
    );
    revalidatePath(`${APPLICATIONS_PATH}/${row.id}`);
    return row;
  });
}

export async function updateDraftApplicationAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  return run(
    "Draft application updated.",
    () =>
      updateDraftApplication(formObject(formData), String(formData.get("institutionId") ?? "")),
    id ? [`${APPLICATIONS_PATH}/${id}`] : [],
  );
}

export async function submitApplicationAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  return run(
    "Application submitted.",
    () => submitApplication(formObject(formData), String(formData.get("institutionId") ?? "")),
    id ? [`${APPLICATIONS_PATH}/${id}`] : [],
  );
}

export async function cancelApplicationAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  return run(
    "Application cancelled.",
    () => cancelApplication(formObject(formData), String(formData.get("institutionId") ?? "")),
    id ? [`${APPLICATIONS_PATH}/${id}`] : [],
  );
}

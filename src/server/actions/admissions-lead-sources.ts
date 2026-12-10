"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  changeLeadPrimarySource,
  createLeadSource,
  setLeadClosingSource,
  setLeadSourceActive,
  updateLeadSource,
} from "@/server/services/admissions/lead-sources";

export type AdmissionsLeadSourcesActionResult =
  | {
      ok: true;
      message: string;
      id?: string;
      leadId?: string;
      sourceId?: string;
      sourceName?: string;
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const SETTINGS_PATH = "/admissions/settings";
const LEADS_PATH = "/admissions/leads";

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

function boolFromForm(value: FormDataEntryValue | null) {
  if (value === "true" || value === "on" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  return undefined;
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  paths: string[] = [SETTINGS_PATH],
): Promise<AdmissionsLeadSourcesActionResult> {
  try {
    const result = await work();
    for (const path of paths) revalidatePath(path);
    const payload =
      result && typeof result === "object" ? (result as Record<string, unknown>) : null;
    const id = payload && "id" in payload ? String(payload.id ?? "") : undefined;
    const leadId = payload && "leadId" in payload ? String(payload.leadId ?? "") : undefined;
    const sourceId =
      payload && "sourceId" in payload ? String(payload.sourceId ?? "") : undefined;
    const sourceName =
      payload && "sourceName" in payload ? String(payload.sourceName ?? "") : undefined;
    return {
      ok: true,
      message: label,
      id: id || undefined,
      leadId: leadId || undefined,
      sourceId: sourceId || undefined,
      sourceName: sourceName || undefined,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead sources action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

function sourceFields(formData: FormData) {
  const raw = formObject(formData);
  return {
    name: String(raw.name ?? ""),
    category: String(raw.category ?? "OTHER"),
    code: raw.code ? String(raw.code) : undefined,
    isActive: boolFromForm(formData.get("isActive")),
  };
}

export async function createLeadSourceAction(formData: FormData) {
  return run("Lead source created.", () =>
    createLeadSource({
      ...sourceFields(formData),
      isActive: boolFromForm(formData.get("isActive")) ?? true,
    }),
  );
}

export async function updateLeadSourceAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  return run("Lead source updated.", () => updateLeadSource(id, sourceFields(formData)));
}

export async function setLeadSourceActiveAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const isActive = boolFromForm(formData.get("isActive")) ?? false;
  return run(isActive ? "Lead source activated." : "Lead source deactivated.", () =>
    setLeadSourceActive(id, isActive),
  );
}

export async function changeLeadPrimarySourceAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  const newSourceId = String(formData.get("newSourceId") ?? "");
  const reason = String(formData.get("reason") ?? "");
  return run(
    "Primary source updated.",
    () => changeLeadPrimarySource({ leadId, newSourceId, reason }),
    [LEADS_PATH, `${LEADS_PATH}/${leadId}`, SETTINGS_PATH, "/admissions/applications"],
  );
}

export async function setLeadClosingSourceAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  const sourceId = String(formData.get("sourceId") ?? "");
  const note = String(formData.get("note") ?? "");
  return run(
    "Closing source confirmed.",
    () => setLeadClosingSource({ leadId, sourceId, note }),
    [LEADS_PATH, `${LEADS_PATH}/${leadId}`],
  );
}

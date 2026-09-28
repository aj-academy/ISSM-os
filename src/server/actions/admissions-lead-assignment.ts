"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  bulkAssignLeads,
  deactivateProgrammeAssignmentRule,
  reassignLead,
  upsertAssignmentSettings,
  upsertProgrammeAssignmentRule,
} from "@/server/services/admissions/lead-assignment";

export type AdmissionsLeadAssignmentActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const LEADS_PATH = "/admissions/leads";
const SETTINGS_PATH = "/admissions/settings";

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  extraPaths: string[] = [],
): Promise<AdmissionsLeadAssignmentActionResult> {
  try {
    const result = await work();
    revalidatePath(LEADS_PATH);
    revalidatePath(SETTINGS_PATH);
    revalidatePath("/admissions/dashboard");
    for (const path of extraPaths) revalidatePath(path);
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    return { ok: true, message: label, id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead assignment action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function updateAssignmentSettingsAction(formData: FormData) {
  return run("Assignment settings updated.", () => upsertAssignmentSettings(formObject(formData)));
}

export async function upsertProgrammeAssignmentRuleAction(formData: FormData) {
  return run("Assignment rule saved.", () => upsertProgrammeAssignmentRule(formObject(formData)));
}

export async function deactivateProgrammeAssignmentRuleAction(formData: FormData) {
  return run("Assignment rule deactivated.", () =>
    deactivateProgrammeAssignmentRule(formObject(formData)),
  );
}

export async function reassignLeadAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Lead reassigned.",
    () => reassignLead(formObject(formData)),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function bulkAssignLeadsAction(formData: FormData) {
  try {
    const result = await bulkAssignLeads(formObject(formData));
    revalidatePath(LEADS_PATH);
    revalidatePath("/admissions/dashboard");
    return {
      ok: true as const,
      message: `Assigned ${result.assigned} lead(s). ${result.skipped.length} skipped.`,
      assigned: result.assigned,
      skipped: result.skipped,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions bulk assign action failed");
    }
    return { ok: false as const, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

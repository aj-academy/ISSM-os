"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  cancelFollowup,
  completeFollowup,
  createScheduledFollowup,
  rescheduleFollowup,
} from "@/server/services/admissions/lead-followups";
import { logCall } from "@/server/services/admissions/lead-calls";
import {
  cancelCrmTask,
  completeCrmTask,
  createCrmTask,
  reassignCrmTask,
  updateCrmTask,
} from "@/server/services/admissions/crm-tasks";

export type AdmissionsCrmActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const WORK_PATH = "/admissions/work";
const LEADS_PATH = "/admissions/leads";
const DASHBOARD_PATH = "/admissions/dashboard";

function formObject(formData: FormData) {
  return admissionsFormPayload(formData, { dropEmpty: ["assignedToUserId"] });
}

/** Id-based follow-up / task operations: leadId is only used for revalidation. */
function idFormObject(formData: FormData) {
  return admissionsFormPayload(formData, { omit: ["leadId"], dropEmpty: ["assignedToUserId"] });
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  extraPaths: string[] = [],
): Promise<AdmissionsCrmActionResult> {
  try {
    const result = await work();
    revalidatePath(WORK_PATH);
    revalidatePath(LEADS_PATH);
    revalidatePath(DASHBOARD_PATH);
    for (const path of extraPaths) revalidatePath(path);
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

export async function createScheduledFollowupAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Follow-up scheduled.",
    () => createScheduledFollowup(formObject(formData), String(formData.get("institutionId") ?? "")),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function completeFollowupAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Follow-up completed.",
    () => completeFollowup(idFormObject(formData)),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function rescheduleFollowupAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Follow-up rescheduled.",
    () => rescheduleFollowup(idFormObject(formData), String(formData.get("institutionId") ?? "")),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function cancelFollowupAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Follow-up cancelled.",
    () => cancelFollowup(idFormObject(formData), String(formData.get("institutionId") ?? "")),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function logCallAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Call logged.",
    () => logCall(formObject(formData), String(formData.get("institutionId") ?? "")),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function createCrmTaskAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Task created.",
    () => createCrmTask(formObject(formData), String(formData.get("institutionId") ?? "")),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function updateCrmTaskAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Task updated.",
    () => updateCrmTask(idFormObject(formData), String(formData.get("institutionId") ?? "")),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function completeCrmTaskAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Task completed.",
    () => completeCrmTask(idFormObject(formData)),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function cancelCrmTaskAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Task cancelled.",
    () => cancelCrmTask(idFormObject(formData), String(formData.get("institutionId") ?? "")),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function reassignCrmTaskAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Task reassigned.",
    () => reassignCrmTask(idFormObject(formData), String(formData.get("institutionId") ?? "")),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

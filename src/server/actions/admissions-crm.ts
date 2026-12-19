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
import { invalidateAdmissionsReportsForInstitution } from "@/server/services/admissions/reporting";
import { invalidateWorkloadCountsForInstitution } from "@/server/services/admissions/workload-counts";
import {
  cancelCrmTask,
  completeCrmTask,
  createCrmTask,
  reassignCrmTask,
  updateCrmTask,
} from "@/server/services/admissions/crm-tasks";

import type { AdmissionLeadCrmEvent } from "@/server/services/admissions/crm-events";
import type {
  AdmissionCrmTask,
  AdmissionLeadCall,
  AdmissionLeadFollowupRecord,
  AdmissionLeadStatus,
} from "@/types/admissions";

export type AdmissionsCrmDelta = {
  call?: AdmissionLeadCall;
  followup?: AdmissionLeadFollowupRecord | null;
  createdFollowup?: AdmissionLeadFollowupRecord | null;
  createdOpenFollowup?: AdmissionLeadFollowupRecord | null;
  task?: AdmissionCrmTask;
  crmEvents?: AdmissionLeadCrmEvent[];
  leadStatus?: AdmissionLeadStatus;
  nextFollowUpAt?: string | null;
  idempotentReplay?: boolean;
};

export type AdmissionsCrmActionResult =
  | { ok: true; message: string; id?: string; delta?: AdmissionsCrmDelta }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const WORK_PATH = "/admissions/work";
const LEADS_PATH = "/admissions/leads";
const DASHBOARD_PATH = "/admissions/dashboard";

function formObject(formData: FormData) {
  return admissionsFormPayload(formData, {
    omit: ["clientManaged"],
    dropEmpty: ["assignedToUserId"],
  });
}

/** Id-based follow-up / task operations: leadId is only used for revalidation. */
function idFormObject(formData: FormData) {
  return admissionsFormPayload(formData, {
    omit: ["leadId", "clientManaged", "clientRequestId"],
    dropEmpty: ["assignedToUserId"],
  });
}

function extractCrmDelta(result: unknown): AdmissionsCrmDelta | undefined {
  if (!result || typeof result !== "object") return undefined;
  const r = result as Record<string, unknown>;
  const crmEvents = Array.isArray(r.crmEvents)
    ? (r.crmEvents as AdmissionLeadCrmEvent[])
    : undefined;
  const nextFollowUpAt =
    "nextFollowUpAt" in r ? ((r.nextFollowUpAt as string | null) ?? null) : undefined;
  const leadStatus =
    typeof r.leadStatus === "string" ? (r.leadStatus as AdmissionLeadStatus) : undefined;
  const idempotentReplay =
    typeof r.idempotentReplay === "boolean" ? r.idempotentReplay : undefined;

  if ("outcome" in r && "called_at" in r) {
    const {
      createdFollowupId: _cid,
      createdFollowup,
      crmEvents: _ce,
      leadStatus: _ls,
      nextFollowUpAt: _nfa,
      idempotentReplay: _ir,
      ...callRest
    } = r;
    return {
      call: callRest as unknown as AdmissionLeadCall,
      createdFollowup: (createdFollowup as AdmissionLeadFollowupRecord | null | undefined) ?? null,
      crmEvents,
      leadStatus,
      nextFollowUpAt,
      idempotentReplay,
    };
  }
  if ("follow_up_type" in r && "summary" in r) {
    const { crmEvents: _ce, nextFollowUpAt: _nfa, idempotentReplay: _ir, ...fuRest } = r;
    return {
      followup: fuRest as unknown as AdmissionLeadFollowupRecord,
      crmEvents,
      nextFollowUpAt,
      idempotentReplay,
    };
  }
  if ("title" in r && "assigned_to_user_id" in r) {
    const { crmEvents: _ce, idempotentReplay: _ir, ...taskRest } = r;
    return {
      task: taskRest as unknown as AdmissionCrmTask,
      crmEvents,
      idempotentReplay,
    };
  }
  return undefined;
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  options?: {
    leadPath?: string | null;
    clientManaged?: boolean;
    revalidateDashboard?: boolean;
  },
): Promise<AdmissionsCrmActionResult> {
  try {
    const result = await work();
    // Client-managed CRM shells refresh locally — skip Next path revalidation (major latency).
    if (!options?.clientManaged) {
      revalidatePath(WORK_PATH);
      revalidatePath(LEADS_PATH);
      if (options?.revalidateDashboard !== false) {
        revalidatePath(DASHBOARD_PATH);
      }
      if (options?.leadPath) {
        revalidatePath(options.leadPath);
      }
    }
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    return { ok: true, message: label, id, delta: extractCrmDelta(result) };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions CRM action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

function actionOptions(formData: FormData, revalidateDashboard = true) {
  const leadId = String(formData.get("leadId") ?? "");
  return {
    leadPath: leadId ? `${LEADS_PATH}/${leadId}` : null,
    clientManaged: formData.get("clientManaged") === "true",
    revalidateDashboard,
  };
}

export async function createScheduledFollowupAction(formData: FormData) {
  return run(
    "Follow-up scheduled.",
    () => createScheduledFollowup(formObject(formData), String(formData.get("institutionId") ?? "")),
    actionOptions(formData, true),
  );
}

export async function completeFollowupAction(formData: FormData) {
  return run(
    "Follow-up completed.",
    () => completeFollowup(idFormObject(formData)),
    actionOptions(formData, true),
  );
}

export async function rescheduleFollowupAction(formData: FormData) {
  return run(
    "Follow-up rescheduled.",
    () => rescheduleFollowup(idFormObject(formData), String(formData.get("institutionId") ?? "")),
    actionOptions(formData, true),
  );
}

export async function cancelFollowupAction(formData: FormData) {
  return run(
    "Follow-up cancelled.",
    () => cancelFollowup(idFormObject(formData), String(formData.get("institutionId") ?? "")),
    actionOptions(formData, true),
  );
}

export async function logCallAction(formData: FormData) {
  const institutionId = String(formData.get("institutionId") ?? "");
  const res = await run(
    "Call logged.",
    () => logCall(formObject(formData), institutionId),
    actionOptions(formData, false),
  );
  if (res.ok && institutionId) {
    invalidateWorkloadCountsForInstitution(institutionId);
    invalidateAdmissionsReportsForInstitution(institutionId);
  }
  return res;
}

/**
 * Lead list post-call modal — one round-trip for call log + optional status change.
 * Skips Next revalidation when clientManaged (list refreshes itself).
 */
export async function logLeadListCallOutcomeAction(formData: FormData): Promise<
  | {
      ok: true;
      message: string;
      leadId: string;
      leadStatus?: AdmissionLeadStatus;
      callOutcome?: import("@/types/admissions").AdmissionLeadCallOutcome;
      calledAt?: string;
      staffName?: string | null;
      idempotentReplay?: boolean;
    }
  | {
      ok: false;
      message: string;
      fieldErrors?: Record<string, string>;
      callSaved?: boolean;
      leadId?: string;
      leadStatus?: AdmissionLeadStatus;
      callOutcome?: import("@/types/admissions").AdmissionLeadCallOutcome;
      calledAt?: string;
      staffName?: string | null;
    }
> {
  const institutionId = String(formData.get("institutionId") ?? "");
  const leadId = String(formData.get("leadId") ?? "");
  const clientManaged = formData.get("clientManaged") === "true";
  const nextStatusRaw = String(formData.get("leadStatus") ?? "").trim();
  const currentStatusRaw = String(formData.get("currentStatus") ?? "").trim();
  const outcomeRaw = String(formData.get("outcome") ?? "").trim();

  try {
    // When reactivating a NOT_INTERESTED or CLOSED lead while logging a call
    // outcome that schedules a follow-up (CALLBACK_REQUESTED / FOLLOW_UP_REQUIRED),
    // update the lead status first so admissions_crm_log_call sees the active
    // destination status instead of rejecting follow-up creation on a terminal lead.
    const willCreateFollowup =
      outcomeRaw === "CALLBACK_REQUESTED" ||
      outcomeRaw === "FOLLOW_UP_REQUIRED" ||
      formData.get("createFollowupAfterCall") === "true";
    const isReactivatingForFollowup =
      willCreateFollowup &&
      Boolean(leadId) &&
      (currentStatusRaw === "NOT_INTERESTED" || currentStatusRaw === "CLOSED") &&
      Boolean(nextStatusRaw) &&
      nextStatusRaw !== currentStatusRaw &&
      nextStatusRaw !== "CONVERTED" &&
      nextStatusRaw !== "NOT_INTERESTED" &&
      nextStatusRaw !== "CLOSED";

    let preUpdatedStatus: AdmissionLeadStatus | undefined;
    if (isReactivatingForFollowup) {
      const { changeLeadStatus } = await import("@/server/services/admissions/leads");
      const updated = await changeLeadStatus(
        { id: leadId, status: nextStatusRaw },
        institutionId,
      );
      preUpdatedStatus = updated.status as AdmissionLeadStatus;
    }

    // Strict call schema — strip list-only fields before parse.
    const callInput = admissionsFormPayload(formData, {
      omit: ["clientManaged", "leadStatus", "currentStatus"],
    });
    const call = await logCall(callInput, institutionId);
    let leadStatus: AdmissionLeadStatus | undefined =
      (call.leadStatus as AdmissionLeadStatus | undefined) ?? preUpdatedStatus;

    // Compare against the post-call status (e.g. NEW auto-advanced to CONTACTED
    // after CONNECTED/INTERESTED) so we never trigger a redundant same-status
    // transition that fails with "Lead is already CONTACTED."
    const effectiveCurrentStatus = leadStatus ?? currentStatusRaw;
    const shouldUpdateStatus =
      Boolean(leadId) &&
      Boolean(nextStatusRaw) &&
      nextStatusRaw !== effectiveCurrentStatus &&
      nextStatusRaw !== "CONVERTED";

    if (shouldUpdateStatus) {
      try {
        const { changeLeadStatus } = await import("@/server/services/admissions/leads");
        const updated = await changeLeadStatus(
          { id: leadId, status: nextStatusRaw },
          institutionId,
        );
        leadStatus = updated.status as AdmissionLeadStatus;
      } catch (statusError) {
        const safeStatus = toSafeClientError(statusError);
        if (safeStatus.code === "INTERNAL_ERROR") {
          logger.error("Admissions lead-list call outcome status update failed after call log");
        }
        if (!clientManaged) {
          revalidatePath(WORK_PATH);
          revalidatePath(LEADS_PATH);
        }
        return {
          ok: false,
          message: `Call was logged, but lead status could not be updated: ${safeStatus.message}`,
          fieldErrors: safeStatus.fieldErrors,
          callSaved: true,
          leadId,
          leadStatus,
          callOutcome: call.outcome,
          calledAt: call.called_at,
          staffName: call.staff_name ?? null,
        };
      }
    }

    if (institutionId) {
      invalidateWorkloadCountsForInstitution(institutionId);
      invalidateAdmissionsReportsForInstitution(institutionId);
    }

    if (!clientManaged) {
      revalidatePath(WORK_PATH);
      revalidatePath(LEADS_PATH);
    }

    const statusUpdated =
      shouldUpdateStatus ||
      (Boolean(nextStatusRaw) &&
        nextStatusRaw !== currentStatusRaw &&
        leadStatus === nextStatusRaw);

    return {
      ok: true,
      message: statusUpdated ? "Call logged and status updated." : "Call logged.",
      leadId,
      leadStatus,
      callOutcome: call.outcome,
      calledAt: call.called_at,
      staffName: call.staff_name ?? null,
      idempotentReplay: call.idempotentReplay,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead-list call outcome action failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createCrmTaskAction(formData: FormData) {
  return run(
    "Task created.",
    () => createCrmTask(formObject(formData), String(formData.get("institutionId") ?? "")),
    actionOptions(formData, false),
  );
}

export async function updateCrmTaskAction(formData: FormData) {
  return run(
    "Task updated.",
    () => updateCrmTask(idFormObject(formData), String(formData.get("institutionId") ?? "")),
    actionOptions(formData, false),
  );
}

export async function completeCrmTaskAction(formData: FormData) {
  return run(
    "Task completed.",
    () => completeCrmTask(idFormObject(formData)),
    actionOptions(formData, false),
  );
}

export async function cancelCrmTaskAction(formData: FormData) {
  return run(
    "Task cancelled.",
    () => cancelCrmTask(idFormObject(formData), String(formData.get("institutionId") ?? "")),
    actionOptions(formData, false),
  );
}

export async function reassignCrmTaskAction(formData: FormData) {
  return run(
    "Task reassigned.",
    () => reassignCrmTask(idFormObject(formData), String(formData.get("institutionId") ?? "")),
    actionOptions(formData, false),
  );
}

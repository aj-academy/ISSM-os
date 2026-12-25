"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  addLeadFollowup,
  addLeadNote,
  assignLead,
  changeLeadStatus,
  convertLead,
  createLead,
  deleteLeads,
  updateLead,
} from "@/server/services/admissions/leads";
import type { AdmissionLeadCrmEvent } from "@/server/services/admissions/crm-events";
import { invalidateAdmissionsReportsForInstitution } from "@/server/services/admissions/reporting";
import { invalidateWorkloadCountsForInstitution } from "@/server/services/admissions/workload-counts";
import type { AdmissionLeadFollowupRecord, AdmissionLeadStatus } from "@/types/admissions";

export type AdmissionsLeadsCrmDelta = {
  followup?: AdmissionLeadFollowupRecord | null;
  createdOpenFollowup?: AdmissionLeadFollowupRecord | null;
  crmEvents?: AdmissionLeadCrmEvent[];
  leadStatus?: AdmissionLeadStatus;
  nextFollowUpAt?: string | null;
  idempotentReplay?: boolean;
  callSummary?: import("@/lib/admissions/lead-communication-status").LeadCallSummary | null;
  whatsappSummary?: import("@/lib/admissions/lead-communication-status").LeadWhatsAppSummary | null;
  lead?: import("@/types/admissions").AdmissionLeadListItem;
};

export type AdmissionsLeadsActionResult =
  | {
      ok: true;
      message: string;
      id?: string;
      convertedApplicationId?: string;
      deleted?: number;
      skipped?: number;
      skippedDetails?: Array<{ leadId: string; reason: string }>;
      bulkOperationId?: string;
      requested?: number;
      outcome?: "CREATED" | "EXISTING_LEAD" | "AMBIGUOUS_DUPLICATE";
      existingLeadId?: string | null;
      emailMatchLeadId?: string | null;
      delta?: AdmissionsLeadsCrmDelta;
    }
  | {
      ok: false;
      message: string;
      fieldErrors?: Record<string, string>;
      outcome?: string;
      existingLeadId?: string | null;
      emailMatchLeadId?: string | null;
      deleted?: number;
      skipped?: number;
      skippedDetails?: Array<{ leadId: string; reason: string }>;
      bulkOperationId?: string;
    };

const LEADS_PATH = "/admissions/leads";

function formObject(formData: FormData) {
  return admissionsFormPayload(formData, { omit: ["clientManaged"] });
}

function extractLeadCrmDelta(result: unknown): AdmissionsLeadsCrmDelta | undefined {
  if (!result || typeof result !== "object") return undefined;
  const r = result as Record<string, unknown>;
  const crmEvents = Array.isArray(r.crmEvents)
    ? (r.crmEvents as AdmissionLeadCrmEvent[])
    : r.crmEvent && typeof r.crmEvent === "object"
      ? [r.crmEvent as AdmissionLeadCrmEvent]
      : undefined;
  const nextFollowUpAt =
    "nextFollowUpAt" in r ? ((r.nextFollowUpAt as string | null) ?? null) : undefined;
  const leadStatus =
    typeof r.leadStatus === "string"
      ? (r.leadStatus as AdmissionLeadStatus)
      : "lead_number" in r && typeof r.status === "string"
        ? (r.status as AdmissionLeadStatus)
        : undefined;
  const idempotentReplay =
    typeof r.idempotentReplay === "boolean" ? r.idempotentReplay : undefined;
  const callSummary =
    r.callSummary && typeof r.callSummary === "object"
      ? (r.callSummary as import("@/lib/admissions/lead-communication-status").LeadCallSummary)
      : undefined;
  const whatsappSummary =
    r.whatsappSummary && typeof r.whatsappSummary === "object"
      ? (r.whatsappSummary as import("@/lib/admissions/lead-communication-status").LeadWhatsAppSummary)
      : undefined;

  if ("followup" in r && "crmEvent" in r) {
    return {
      followup: (r.followup as AdmissionLeadFollowupRecord | null | undefined) ?? null,
      crmEvents,
      idempotentReplay,
    };
  }
  if ("follow_up_type" in r && "summary" in r) {
    const {
      crmEvents: _ce,
      createdOpenFollowup,
      leadStatus: _ls,
      nextFollowUpAt: _nfa,
      idempotentReplay: _ir,
      ...fuRest
    } = r;
    return {
      followup: fuRest as unknown as AdmissionLeadFollowupRecord,
      createdOpenFollowup:
        (createdOpenFollowup as AdmissionLeadFollowupRecord | null | undefined) ?? null,
      crmEvents,
      leadStatus,
      nextFollowUpAt,
      idempotentReplay,
    };
  }
  if (
    crmEvents ||
    leadStatus ||
    nextFollowUpAt !== undefined ||
    callSummary !== undefined ||
    whatsappSummary !== undefined
  ) {
    return {
      crmEvents,
      leadStatus,
      nextFollowUpAt,
      idempotentReplay,
      callSummary,
      whatsappSummary,
    };
  }
  return undefined;
}

async function runCrmLeadAction(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  options?: {
    leadPath?: string | null;
    clientManaged?: boolean;
    revalidateLeads?: boolean;
    revalidateWork?: boolean;
    revalidateDashboard?: boolean;
  },
): Promise<AdmissionsLeadsActionResult> {
  try {
    const result = await work();
    if (options?.revalidateLeads !== false) revalidatePath(LEADS_PATH);
    if (options?.revalidateWork) revalidatePath("/admissions/work");
    if (options?.revalidateDashboard) revalidatePath("/admissions/dashboard");
    if (options?.leadPath && !options.clientManaged) revalidatePath(options.leadPath);
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    return { ok: true, message: label, id, delta: extractLeadCrmDelta(result) };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions leads action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

async function run(
  label: string,
  work: () => Promise<{ id?: string; converted_application_id?: string | null } | unknown>,
  extraPaths: string[] = [],
): Promise<AdmissionsLeadsActionResult> {
  try {
    const result = await work();
    revalidatePath(LEADS_PATH);
    revalidatePath("/admissions/dashboard");
    revalidatePath("/admissions/applications");
    for (const path of extraPaths) revalidatePath(path);
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    const convertedApplicationId =
      result &&
      typeof result === "object" &&
      "converted_application_id" in result &&
      typeof result.converted_application_id === "string"
        ? result.converted_application_id
        : undefined;
    return { ok: true, message: label, id, convertedApplicationId };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions leads action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createLeadAction(formData: FormData): Promise<AdmissionsLeadsActionResult> {
  const institutionId = String(formData.get("institutionId") ?? "");
  try {
    const result = await createLead(
      formObject(formData),
      institutionId,
    );
    if (institutionId) {
      invalidateWorkloadCountsForInstitution(institutionId);
      invalidateAdmissionsReportsForInstitution(institutionId);
    }
    revalidatePath(LEADS_PATH);
    revalidatePath("/admissions/dashboard");
    if (result.outcome === "CREATED" && result.lead) {
      return {
        ok: true,
        message: "Lead created.",
        id: result.lead.id,
        outcome: "CREATED",
      };
    }
    if (result.outcome === "EXISTING_LEAD") {
      const existingId = result.lead?.id ?? result.existingLeadId ?? undefined;
      if (!existingId || !result.lead) {
        return {
          ok: false,
          message:
            "This lead already exists in the ISSM Admissions CRM. The concerned team members will be notified. Please contact the Admissions Admin if reassignment is required.",
          outcome: "EXISTING_LEAD",
          existingLeadId: result.existingLeadId,
          fieldErrors: {
            mobile:
              "This lead already exists in the ISSM Admissions CRM. The concerned team members will be notified. Please contact the Admissions Admin if reassignment is required.",
          },
        };
      }
      return {
        ok: true,
        message:
          "This lead already exists. Recorded in Duplicate Inbox and opening the existing lead.",
        id: existingId,
        outcome: "EXISTING_LEAD",
        existingLeadId: result.existingLeadId,
      };
    }
    return {
      ok: false,
      message:
        "Mobile and email match different existing leads. Resolve the duplicate in Duplicate Inbox before creating.",
      outcome: "AMBIGUOUS_DUPLICATE",
      fieldErrors: { mobile: "Ambiguous duplicate", email: "Ambiguous duplicate" },
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions leads action failed", { label: "createLead" });
    }
    return {
      ok: false,
      message: safe.message,
      fieldErrors: safe.fieldErrors,
      outcome: "VALIDATION_ERROR",
    };
  }
}

export async function updateLeadAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  return run(
    "Lead updated.",
    () => updateLead(formObject(formData), String(formData.get("institutionId") ?? "")),
    id ? [`${LEADS_PATH}/${id}`] : [],
  );
}

export async function updateLeadDetailsAction(
  formData: FormData,
): Promise<AdmissionsLeadsActionResult> {
  const id = String(formData.get("id") ?? "");
  const institutionId = String(formData.get("institutionId") ?? "");
  try {
    const { updateLeadDetails } = await import("@/server/services/admissions/lead-edit");
    const lead = await updateLeadDetails(admissionsFormPayload(formData), institutionId);
    revalidatePath(LEADS_PATH);
    if (id) revalidatePath(`${LEADS_PATH}/${id}`);
    revalidatePath("/admissions/communications");
    return {
      ok: true,
      message: "Lead updated.",
      id: lead.id,
      delta: { lead },
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions leads action failed", { label: "updateLeadDetails" });
    }
    return {
      ok: false,
      message: safe.message,
      fieldErrors: safe.fieldErrors,
    };
  }
}

export async function loadLeadEditCataloguesAction(leadId: string) {
  try {
    const { loadLeadEditCatalogues } = await import("@/server/services/admissions/lead-edit");
    const catalogues = await loadLeadEditCatalogues(leadId);
    return { ok: true as const, catalogues };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message, catalogues: null };
  }
}

export async function changeLeadStatusAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const institutionId = String(formData.get("institutionId") ?? "");
  const clientManaged = formData.get("clientManaged") === "true";
  const res = await runCrmLeadAction(
    "Lead status updated.",
    () =>
      changeLeadStatus(
        admissionsFormPayload(formData, {
          omit: ["clientManaged", "clientRequestId", "currentStatus", "leadStatus"],
        }),
        institutionId,
      ),
    {
      leadPath: id ? `${LEADS_PATH}/${id}` : null,
      clientManaged,
      // Client-managed desks refresh locally — avoid expensive path revalidation.
      revalidateLeads: !clientManaged,
      revalidateDashboard: !clientManaged,
    },
  );
  if (res.ok && institutionId) {
    invalidateWorkloadCountsForInstitution(institutionId);
    invalidateAdmissionsReportsForInstitution(institutionId);
  }
  return res;
}

function revalidateAfterLeadArchive() {
  revalidatePath(LEADS_PATH);
  revalidatePath("/admissions/dashboard");
  revalidatePath("/admissions/work");
  revalidatePath("/admissions/calls");
  revalidatePath("/admissions/reports");
  revalidatePath("/admissions/deleted-leads");
  revalidatePath("/super-admin/deleted-leads");
  revalidatePath("/super-admin/data-protection/trash");
}

/** Delete (recoverable soft-delete) one lead; Super Admin can restore from Trash & Recovery. */
export async function deleteLeadAction(formData: FormData): Promise<AdmissionsLeadsActionResult> {
  const id = String(formData.get("id") ?? "");
  const institutionId = String(formData.get("institutionId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const reasonNotes = String(formData.get("reasonNotes") ?? "").trim();
  try {
    const result = await deleteLeads(
      {
        leadIds: [id],
        reason,
        ...(reasonNotes ? { reasonNotes } : {}),
      },
      institutionId,
    );
    revalidateAfterLeadArchive();
    if (result.deleted === 0) {
      return {
        ok: false,
        message: result.skipped[0]?.reason ?? "Lead could not be deleted.",
      };
    }
    return {
      ok: true,
      message: "Lead deleted. Super Admin can restore it from Trash & Recovery.",
      id,
      deleted: result.deleted,
      skipped: result.skipped.length,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions lead delete action failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

/** Delete (recoverable soft-delete) selected leads in one bulk operation. */
export async function bulkDeleteLeadsAction(formData: FormData): Promise<AdmissionsLeadsActionResult> {
  const institutionId = String(formData.get("institutionId") ?? "");
  const leadIds = String(formData.get("leadIds") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const reasonNotes = String(formData.get("reasonNotes") ?? "").trim();
  const bulkOperationIdRaw = String(formData.get("bulkOperationId") ?? "").trim();
  const finalizeNotifyRaw = String(formData.get("finalizeNotify") ?? "true").trim();
  const finalizeNotify = finalizeNotifyRaw !== "false";
  try {
    const result = await deleteLeads(
      {
        leadIds,
        reason,
        ...(reasonNotes ? { reasonNotes } : {}),
        ...(bulkOperationIdRaw ? { bulkOperationId: bulkOperationIdRaw } : {}),
        finalizeNotify,
      },
      institutionId,
    );
    // Revalidate only when this request finalizes (last client chunk / single call).
    if (finalizeNotify) {
      revalidateAfterLeadArchive();
    }
    if (result.deleted === 0) {
      return {
        ok: false,
        message:
          result.skipped[0]?.reason ??
          "No leads were deleted. Converted or already-deleted leads are skipped.",
        deleted: 0,
        skipped: result.skipped.length,
        skippedDetails: result.skipped,
        bulkOperationId: result.bulkOperationId,
      };
    }
    const skippedNote =
      result.skipped.length > 0 ? ` ${result.skipped.length} skipped.` : "";
    const bulkNote = result.bulkOperationId ? ` Bulk ref ${result.bulkOperationId.slice(0, 8)}.` : "";
    return {
      ok: true,
      message: `Deleted ${result.deleted} lead(s).${bulkNote}${skippedNote}`,
      deleted: result.deleted,
      skipped: result.skipped.length,
      skippedDetails: result.skipped,
      bulkOperationId: result.bulkOperationId,
      requested: result.requested,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions bulk lead delete action failed");
    }
    const fieldMessage = safe.fieldErrors
      ? Object.values(safe.fieldErrors).find((value) => Boolean(value?.trim()))
      : undefined;
    return {
      ok: false,
      message: fieldMessage || safe.message,
      fieldErrors: safe.fieldErrors,
    };
  }
}

export async function assignLeadAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const institutionId = String(formData.get("institutionId") ?? "");
  const res = await run(
    "Lead assigned.",
    () => assignLead(formObject(formData), institutionId),
    id ? [`${LEADS_PATH}/${id}`] : [],
  );
  if (res.ok && institutionId) {
    invalidateWorkloadCountsForInstitution(institutionId);
    invalidateAdmissionsReportsForInstitution(institutionId);
  }
  return res;
}

export async function addLeadFollowupAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return runCrmLeadAction(
    "Follow-up added.",
    () => addLeadFollowup(formObject(formData), String(formData.get("institutionId") ?? "")),
    {
      leadPath: leadId ? `${LEADS_PATH}/${leadId}` : null,
      clientManaged: formData.get("clientManaged") === "true",
      revalidateWork: true,
    },
  );
}

export async function addLeadNoteAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return runCrmLeadAction(
    "Note saved.",
    () => addLeadNote(formObject(formData), String(formData.get("institutionId") ?? "")),
    {
      leadPath: leadId ? `${LEADS_PATH}/${leadId}` : null,
      clientManaged: formData.get("clientManaged") === "true",
      revalidateLeads: false,
      revalidateDashboard: false,
    },
  );
}

/**
 * Logs phone / WhatsApp / email deep-link open or WhatsApp composed/manual-sent confirmation.
 * Used when staff opens tel: / wa.me / mailto from Lead Desk or confirms a WhatsApp send.
 */
export async function logLeadChannelInitiationAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  const channel = String(formData.get("channel") ?? "").toUpperCase();
  const clientRequestId = String(formData.get("clientRequestId") ?? "").trim() || undefined;
  const recipient = String(formData.get("recipient") ?? "").trim() || undefined;
  const messageBodyRaw = formData.get("messageBody");
  const messageBody = typeof messageBodyRaw === "string" ? messageBodyRaw : undefined;
  const whatsappStatusRaw = String(formData.get("whatsappStatus") ?? "").trim().toUpperCase();
  const whatsappStatus =
    whatsappStatusRaw === "WHATSAPP_COMPOSED" ||
    whatsappStatusRaw === "WHATSAPP_OPENED" ||
    whatsappStatusRaw === "WHATSAPP_SENT_MANUAL"
      ? (whatsappStatusRaw as "WHATSAPP_COMPOSED" | "WHATSAPP_OPENED" | "WHATSAPP_SENT_MANUAL")
      : undefined;
  const kind =
    channel === "PHONE" ? "PHONE" : channel === "EMAIL" ? "EMAIL" : "WHATSAPP";
  const summary =
    kind === "PHONE"
      ? "Call initiated"
      : kind === "EMAIL"
        ? "Email compose opened"
        : whatsappStatus === "WHATSAPP_SENT_MANUAL"
          ? "WhatsApp sent — manually confirmed"
          : whatsappStatus === "WHATSAPP_COMPOSED"
            ? "WhatsApp message composed"
            : "WhatsApp opened";
  const { logLeadChannelOpened } = await import("@/server/services/admissions/leads");
  return runCrmLeadAction(
    summary,
    () =>
      logLeadChannelOpened(
        {
          leadId,
          channel: kind,
          clientRequestId,
          recipient,
          messageBody,
          whatsappStatus,
        },
        String(formData.get("institutionId") ?? ""),
      ),
    {
      leadPath: leadId ? `${LEADS_PATH}/${leadId}` : null,
      clientManaged: formData.get("clientManaged") === "true",
      revalidateLeads: false,
      revalidateDashboard: false,
    },
  );
}

export async function convertLeadAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Lead converted to application.",
    () => convertLead(formObject(formData), String(formData.get("institutionId") ?? "")),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

export async function resolveDuplicateSubmissionAction(input: {
  id: string;
  status: "RESOLVED" | "NOT_DUPLICATE";
  note?: string;
}) {
  const { resolveDuplicateSubmission } = await import(
    "@/server/services/admissions/lead-duplicate-inbox"
  );
  return run(
    "Duplicate submission marked as reviewed.",
    () => resolveDuplicateSubmission(input),
    ["/admissions/duplicates"],
  );
}

/**
 * Soft page window for Lead Desk DataTable — list rows only (no RSC remount).
 * Used for Next/Prev/pageSize so pagination does not wait on a full soft-nav.
 */
export async function fetchLeadDeskPageAction(input: Record<string, unknown>) {
  try {
    const { listLeads } = await import("@/server/services/admissions/leads");
    const result = await listLeads(input);
    const last = result.rows[result.rows.length - 1];
    return {
      ok: true as const,
      rows: result.rows,
      total: result.total,
      totalExact: Boolean(result.totalExact),
      page: result.page,
      pageSize: result.pageSize,
      nextCursor:
        last?.created_at && last?.id
          ? { createdAt: last.created_at, id: last.id }
          : null,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Lead Desk page fetch failed");
    }
    return {
      ok: false as const,
      message: safe.message,
      rows: [] as Awaited<
        ReturnType<typeof import("@/server/services/admissions/leads").listLeads>
      >["rows"],
      total: 0,
      totalExact: true,
      page: 1,
      pageSize: 50,
      nextCursor: null,
    };
  }
}

"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  addLeadFollowup,
  assignLead,
  changeLeadStatus,
  convertLead,
  createLead,
  deleteLeads,
  updateLead,
} from "@/server/services/admissions/leads";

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
  return admissionsFormPayload(formData);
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
  try {
    const result = await createLead(
      formObject(formData),
      String(formData.get("institutionId") ?? ""),
    );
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
          "This lead already exists in the ISSM Admissions CRM. The concerned team members will be notified. Opening the existing record.",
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

export async function changeLeadStatusAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  return run(
    "Lead status updated.",
    () => changeLeadStatus(formObject(formData), String(formData.get("institutionId") ?? "")),
    id ? [`${LEADS_PATH}/${id}`] : [],
  );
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
  return run(
    "Lead assigned.",
    () => assignLead(formObject(formData), String(formData.get("institutionId") ?? "")),
    id ? [`${LEADS_PATH}/${id}`] : [],
  );
}

export async function addLeadFollowupAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  return run(
    "Follow-up added.",
    () => addLeadFollowup(formObject(formData), String(formData.get("institutionId") ?? "")),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
  );
}

/**
 * Logs phone / WhatsApp / email deep-link open (no send/connect claim).
 * Used when staff opens tel: / wa.me / mailto from Lead Desk.
 */
export async function logLeadChannelInitiationAction(formData: FormData) {
  const leadId = String(formData.get("leadId") ?? "");
  const channel = String(formData.get("channel") ?? "").toUpperCase();
  const kind =
    channel === "PHONE" ? "PHONE" : channel === "EMAIL" ? "EMAIL" : "WHATSAPP";
  const summary =
    kind === "PHONE"
      ? "Phone dialer opened"
      : kind === "EMAIL"
        ? "Email compose opened"
        : "WhatsApp opened";
  const { logLeadChannelOpened } = await import("@/server/services/admissions/leads");
  return run(
    summary,
    () =>
      logLeadChannelOpened(
        { leadId, channel: kind },
        String(formData.get("institutionId") ?? ""),
      ),
    leadId ? [`${LEADS_PATH}/${leadId}`] : [],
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

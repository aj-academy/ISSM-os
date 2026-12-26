import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import {
  parseDeletedLeadTrashList,
  parseLeadRestorePreview,
  type DeletedLeadTrashList,
  type LeadRestorePreview,
} from "@/lib/data-protection/lead-restore";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireCanonicalGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,80}$/;

export type DeletedLeadTrashQuery = {
  search?: string;
  institutionId?: string;
  deletedBy?: string;
  deletedFrom?: string;
  deletedTo?: string;
  status?: "ALL" | "ELIGIBLE" | "ALREADY_RESTORED" | "CONFLICT";
  sort?: "deleted_desc" | "deleted_asc" | "reference";
  limit?: number;
  offset?: number;
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function assertUuid(value: string, label: string) {
  if (!UUID_PATTERN.test(value)) {
    throw new AppError("VALIDATION_ERROR", `${label} is not valid.`);
  }
}

export async function listDeletedLeadsForDataProtection(
  query: DeletedLeadTrashQuery,
): Promise<DeletedLeadTrashList> {
  requireConfigured();
  await requireCanonicalGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const institutionId =
    query.institutionId && UUID_PATTERN.test(query.institutionId) ? query.institutionId : null;
  const deletedBy = query.deletedBy && UUID_PATTERN.test(query.deletedBy) ? query.deletedBy : null;
  const { data, error } = await supabase.rpc("list_data_protection_deleted_leads", {
    p_search: query.search?.trim() || null,
    p_institution_id: institutionId,
    p_deleted_by: deletedBy,
    p_deleted_from: query.deletedFrom && datePattern.test(query.deletedFrom) ? query.deletedFrom : null,
    p_deleted_to: query.deletedTo && datePattern.test(query.deletedTo) ? query.deletedTo : null,
    p_status: query.status ?? "ALL",
    p_sort: query.sort ?? "deleted_desc",
    p_limit: query.limit ?? 25,
    p_offset: query.offset ?? 0,
  });
  if (error) {
    logger.error("Deleted lead trash list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletedLeadTrashList(data);
  if (parsed.code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  const leadIds = parsed.items.map((item) => item.leadId);
  if (leadIds.length === 0) return parsed;

  const { data: reasonRows, error: reasonError } = await supabase
    .from("admission_deleted_leads")
    .select("lead_id, deletion_reason")
    .in("lead_id", leadIds);
  // deletion_reason lands with 20261016120000; keep trash usable before deploy.
  if (reasonError) return parsed;
  const reasonByLead = new Map<string, string | null>();
  for (const row of reasonRows ?? []) {
    const reason = row.deletion_reason;
    reasonByLead.set(
      String(row.lead_id),
      typeof reason === "string" && reason.trim() ? reason.trim() : null,
    );
  }
  return {
    ...parsed,
    items: parsed.items.map((item) => ({
      ...item,
      deletionReason: item.deletionReason ?? reasonByLead.get(item.leadId) ?? null,
    })),
  };
}

async function loadLeadDeletionReason(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  leadId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("admission_deleted_leads")
    .select("deletion_reason, snapshot")
    .eq("lead_id", leadId)
    .maybeSingle();
  if (error || !data) return null;
  if (typeof data.deletion_reason === "string" && data.deletion_reason.trim()) {
    return data.deletion_reason.trim();
  }
  const snapshot = data.snapshot as { deletion_reason?: unknown } | null;
  const fromSnapshot = snapshot?.deletion_reason;
  return typeof fromSnapshot === "string" && fromSnapshot.trim() ? fromSnapshot.trim() : null;
}

export async function previewAdmissionLeadRestore(leadId: string): Promise<LeadRestorePreview> {
  requireConfigured();
  await requireCanonicalGlobalSuperAdmin();
  assertUuid(leadId, "Lead");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("preview_admission_lead_restore", {
    p_lead_id: leadId,
  });
  if (error) {
    logger.error("Lead restore preview failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseLeadRestorePreview(data);
  if (parsed.code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (parsed.deletionReason) return parsed;
  const deletionReason = await loadLeadDeletionReason(supabase, leadId);
  return deletionReason ? { ...parsed, deletionReason } : parsed;
}

export async function restoreAdmissionDeletedLead(input: {
  leadId: string;
  confirmLeadNumber: string;
  requestId: string;
}): Promise<LeadRestorePreview> {
  requireConfigured();
  await requireCanonicalGlobalSuperAdmin();
  assertUuid(input.leadId, "Lead");
  const confirmation = input.confirmLeadNumber.trim();
  if (!confirmation) {
    throw new AppError("VALIDATION_ERROR", "Type the lead reference to confirm restore.");
  }
  if (!REQUEST_ID_PATTERN.test(input.requestId)) {
    throw new AppError("VALIDATION_ERROR", "Restore request is not valid.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("restore_admission_deleted_lead", {
    p_lead_id: input.leadId,
    p_confirm_lead_number: confirmation,
    p_request_id: input.requestId,
  });
  if (error) {
    logger.error("Lead restore failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseLeadRestorePreview(data);
  if (parsed.code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  return parsed;
}

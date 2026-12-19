import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  requireAdmissionsDeletedLeadsMonitor,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AdmissionDeletedLead,
  AdmissionLeadDeletionEvent,
} from "@/types/admissions";

export type DeletedLeadsMonitorFilters = {
  search?: string | null;
  deletedBy?: string | null;
  assignedTo?: string | null;
  source?: string | null;
  reason?: string | null;
  recoveryStatus?: "ALL" | "DELETED" | "RESTORED";
  deletedFrom?: string | null;
  deletedTo?: string | null;
  bulkOperationId?: string | null;
  cursorDeletedAt?: string | null;
  cursorId?: string | null;
  limit?: number;
};

export type DeletedLeadsMonitorListResult = {
  items: AdmissionLeadDeletionEvent[];
  hasMore: boolean;
  /** Historical deletion events today (not erased by restore). */
  deletedToday: number;
  /** Historical deletion events this month (not erased by restore). */
  deletedThisMonth: number;
  currentlyDeletedLeads: number;
  restoredEventsThisMonth: number;
};

export type DeletedLeadDetailResult = {
  archive: AdmissionDeletedLead;
  events: AdmissionLeadDeletionEvent[];
  recoveryStatus: "DELETED" | "RESTORED";
};

function parseMonitorItem(row: Record<string, unknown>): AdmissionLeadDeletionEvent {
  return row as unknown as AdmissionLeadDeletionEvent;
}

export async function listAdmissionsDeletedLeadsMonitor(
  filters: DeletedLeadsMonitorFilters = {},
): Promise<DeletedLeadsMonitorListResult> {
  await requireAdmissionsDeletedLeadsMonitor();
  const supabase = await createAuthenticatedServerClient();
  const limit = Math.min(Math.max(filters.limit ?? 25, 1), 100);

  const { data, error } = await supabase.rpc("list_admissions_deleted_leads_monitor", {
    p_search: filters.search ?? null,
    p_deleted_by: filters.deletedBy ?? null,
    p_assigned_to: filters.assignedTo ?? null,
    p_source: filters.source ?? null,
    p_reason: filters.reason ?? null,
    p_recovery_status: filters.recoveryStatus ?? "ALL",
    p_deleted_from: filters.deletedFrom ?? null,
    p_deleted_to: filters.deletedTo ?? null,
    p_bulk_operation_id: filters.bulkOperationId ?? null,
    p_cursor_deleted_at: filters.cursorDeletedAt ?? null,
    p_cursor_id: filters.cursorId ?? null,
    p_limit: limit,
  });

  if (error) {
    logger.error("Deleted leads monitor list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  const payload = (data ?? {}) as Record<string, unknown>;
  const code = String(payload.code ?? "OK");
  if (code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "Admissions Admin access required.");
  }

  const itemsRaw = Array.isArray(payload.items) ? payload.items : [];
  return {
    items: itemsRaw.map((row) => parseMonitorItem(row as Record<string, unknown>)),
    hasMore: Boolean(payload.hasMore),
    deletedToday: Number(payload.deletedTodayEvents ?? payload.deletedToday ?? 0),
    deletedThisMonth: Number(payload.deletedThisMonthEvents ?? payload.deletedThisMonth ?? 0),
    currentlyDeletedLeads: Number(payload.currentlyDeletedLeads ?? 0),
    restoredEventsThisMonth: Number(payload.restoredEventsThisMonth ?? 0),
  };
}

export async function getAdmissionsDeletedLeadDetail(
  leadId: string,
): Promise<DeletedLeadDetailResult> {
  await requireAdmissionsDeletedLeadsMonitor();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("get_admissions_deleted_lead_detail", {
    p_lead_id: leadId,
  });

  if (error) {
    logger.error("Deleted lead detail failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  const payload = (data ?? {}) as Record<string, unknown>;
  const code = String(payload.code ?? "OK");
  if (code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "Admissions Admin access required.");
  }
  if (code === "NOT_FOUND") {
    throw new AppError("NOT_FOUND", "Deleted lead was not found.");
  }

  const archive = payload.archive as Record<string, unknown> | undefined;
  if (!archive) {
    throw new AppError("NOT_FOUND", "Deleted lead was not found.");
  }

  const eventsRaw = Array.isArray(payload.events) ? payload.events : [];
  return {
    archive: archive as unknown as AdmissionDeletedLead,
    events: eventsRaw.map((row) => parseMonitorItem(row as Record<string, unknown>)),
    recoveryStatus:
      payload.recoveryStatus === "RESTORED" ? "RESTORED" : "DELETED",
  };
}
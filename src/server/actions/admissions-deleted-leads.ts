"use server";

import {
  listAdmissionsDeletedLeadsMonitor,
  type DeletedLeadsMonitorFilters,
  type DeletedLeadsMonitorListResult,
} from "@/server/services/admissions/deleted-leads-monitor";
import { toSafeClientError } from "@/lib/errors/app-error";

export async function listDeletedLeadsMonitorAction(
  filters: DeletedLeadsMonitorFilters,
): Promise<{ ok: true; data: DeletedLeadsMonitorListResult } | { ok: false; message: string }> {
  try {
    const data = await listAdmissionsDeletedLeadsMonitor(filters);
    return { ok: true, data };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}
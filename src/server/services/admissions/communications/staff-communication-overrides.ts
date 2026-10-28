import "server-only";

import {
  isStudentCommunicationCapability,
  type StaffCommunicationOverride,
} from "@/lib/admissions/student-communication-permissions";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";

/**
 * Reads stored overrides for one staff member in one institution.
 * A missing table (migration not applied) or missing privileged credentials
 * returns no overrides so Admissions authorization can continue on role
 * defaults. Counsellors stay denied. Email and WhatsApp send paths still
 * require the service-role client and fail closed without it.
 */
export async function loadStaffCommunicationOverrides(
  institutionId: string,
  staffUserId: string,
): Promise<StaffCommunicationOverride[]> {
  if (!institutionId || !staffUserId) return [];
  if (!isServiceRoleConfigured()) return [];
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_staff_communication_overrides")
    .select("capability, allowed")
    .eq("institution_id", institutionId)
    .eq("staff_user_id", staffUserId);
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205") return [];
    logger.error("loadStaffCommunicationOverrides failed", { code: error.code });
    return [];
  }
  const rows: StaffCommunicationOverride[] = [];
  for (const row of data ?? []) {
    const capability = String(row.capability ?? "");
    if (!isStudentCommunicationCapability(capability)) continue;
    rows.push({ capability, allowed: row.allowed === true });
  }
  return rows;
}

import "server-only";

import {
  isStudentCommunicationCapability,
  type StaffCommunicationOverride,
} from "@/lib/admissions/student-communication-permissions";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";

/**
 * Reads stored overrides for one staff member in one institution.
 * A missing table (migration not applied) returns no overrides so Lead Ops
 * role defaults keep working and counsellors stay denied.
 */
export async function loadStaffCommunicationOverrides(
  institutionId: string,
  staffUserId: string,
): Promise<StaffCommunicationOverride[]> {
  if (!institutionId || !staffUserId) return [];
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

"use server";

import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import {
  getPlatformAuditDetail,
  type PlatformAuditDetail,
} from "@/server/services/global-admin/audit";

export type SuperAdminAuditActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string };

export async function getPlatformAuditDetailAction(
  id: string,
): Promise<SuperAdminAuditActionResult<PlatformAuditDetail>> {
  try {
    const data = await getPlatformAuditDetail(id);
    return { ok: true, data };
  } catch (error) {
    if (isAppError(error)) return { ok: false, message: error.safeMessage };
    return { ok: false, message: toSafeClientError(error).message };
  }
}

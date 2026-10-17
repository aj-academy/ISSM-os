"use server";

import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import {
  getOrganizationCampusDetail,
  type OrganizationCampusDetail,
} from "@/server/services/global-admin/organization";

export type SuperAdminOrganizationActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string };

export async function getOrganizationCampusDetailAction(
  campusId: string,
): Promise<SuperAdminOrganizationActionResult<OrganizationCampusDetail>> {
  try {
    const data = await getOrganizationCampusDetail(campusId);
    return { ok: true, data };
  } catch (error) {
    if (isAppError(error)) return { ok: false, message: error.safeMessage };
    return { ok: false, message: toSafeClientError(error).message };
  }
}

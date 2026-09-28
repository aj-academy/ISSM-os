"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  assignAdmissionsStaffRole,
  listAdmissionsStaffMemberships,
  setAdmissionsStaffMembershipStatus,
  updateAdmissionsStaffRole,
} from "@/server/services/admissions/memberships";
import { searchAdmissionsEligibleUsers } from "@/server/services/admissions/users";

export type AdmissionsActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const TEAM_PATH = "/admissions/team";

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

async function run(
  label: string,
  work: () => Promise<unknown>,
): Promise<AdmissionsActionResult> {
  try {
    await work();
    revalidatePath(TEAM_PATH);
    revalidatePath("/admissions/dashboard");
    return { ok: true, message: label };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function listAdmissionsTeamAction(input: unknown) {
  return listAdmissionsStaffMemberships(input);
}

export async function searchAdmissionsEligibleUsersAction(input: unknown) {
  return searchAdmissionsEligibleUsers(input);
}

export async function assignAdmissionsRoleAction(formData: FormData) {
  return run("Admissions role assigned.", () =>
    assignAdmissionsStaffRole(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateAdmissionsRoleAction(formData: FormData) {
  return run("Admissions role updated.", () =>
    updateAdmissionsStaffRole(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setAdmissionsMembershipStatusAction(formData: FormData) {
  return run("Admissions membership status updated.", () =>
    setAdmissionsStaffMembershipStatus(
      formObject(formData),
      String(formData.get("institutionId") ?? ""),
    ),
  );
}

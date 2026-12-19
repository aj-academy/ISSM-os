"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  assignAdmissionsStaffRole,
  getAdmissionsStaffStatusCounts,
  listAdmissionsStaffMemberships,
  setAdmissionsStaffMembershipStatus,
  updateAdmissionsStaffRole,
} from "@/server/services/admissions/memberships";
import {
  inviteAdmissionsStaff,
  listAdmissionsStaffHistory,
  sendAdmissionsStaffPasswordReset,
} from "@/server/services/admissions/staff-invite";
import {
  getAdmissionsStaffActiveWork,
  removeAdmissionsStaffMembership,
} from "@/server/services/admissions/staff-removal";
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
  const status = String(formData.get("status") ?? "");
  const label =
    status === "ACTIVE"
      ? "Staff member activated."
      : status === "SUSPENDED"
        ? "Staff member suspended."
        : status === "INACTIVE"
          ? "Staff member deactivated."
          : "Admissions membership status updated.";
  return run(label, () =>
    setAdmissionsStaffMembershipStatus(
      formObject(formData),
      String(formData.get("institutionId") ?? ""),
    ),
  );
}

export async function previewAdmissionsStaffRemovalAction(input: {
  membershipId: string;
}): Promise<
  | {
      ok: true;
      canRemove: boolean;
      work: Awaited<ReturnType<typeof getAdmissionsStaffActiveWork>>;
      message?: string;
    }
  | { ok: false; message: string }
> {
  try {
    const work = await getAdmissionsStaffActiveWork({ id: input.membershipId });
    const blockers = work.assignedLeads + work.openFollowUps + work.openTasks;
    if (blockers > 0) {
      return {
        ok: true,
        canRemove: false,
        work,
        message:
          "Unable to remove this staff member because they still own active Admissions work.",
      };
    }
    return { ok: true, canRemove: true, work };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function removeAdmissionsStaffAction(formData: FormData): Promise<AdmissionsActionResult> {
  try {
    const result = await removeAdmissionsStaffMembership(
      formObject(formData),
      String(formData.get("institutionId") ?? ""),
    );
    revalidatePath(TEAM_PATH);
    revalidatePath("/admissions/dashboard");
    const parts: string[] = [];
    if (result.reassigned.leads > 0) parts.push(`${result.reassigned.leads} leads`);
    if (result.reassigned.tasks > 0) parts.push(`${result.reassigned.tasks} tasks`);
    const followUps = result.workBefore.openFollowUps;
    if (followUps > 0 && result.reassigned.leads > 0) {
      parts.push(`${followUps} follow-ups`);
    }
    if (parts.length > 0) {
      return {
        ok: true,
        message: `${parts.join(" and ")} reassigned; staff member removed from Admissions.`,
      };
    }
    return { ok: true, message: "Staff member removed from Admissions." };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions action failed", { label: "removeAdmissionsStaff" });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function listAdmissionsStaffStatusCountsAction() {
  return getAdmissionsStaffStatusCounts();
}

const ADD_STAFF_SUCCESS_MESSAGE = "Invitation sent successfully.";
const ADD_STAFF_FAILURE_MESSAGE =
  "Unable to send the invitation. Please try again or contact your administrator.";

export async function inviteAdmissionsStaffAction(formData: FormData): Promise<AdmissionsActionResult> {
  try {
    const result = await inviteAdmissionsStaff(
      formObject(formData),
      String(formData.get("institutionId") ?? ""),
    );
    revalidatePath(TEAM_PATH);
    revalidatePath("/admissions/dashboard");
    logger.info("Admissions staff invite succeeded", {
      label: "inviteAdmissionsStaff",
      delivery: result.delivery,
      reused: result.reused,
      detail: result.message,
    });
    return { ok: true, message: ADD_STAFF_SUCCESS_MESSAGE };
  } catch (error) {
    const safe = toSafeClientError(error);
    logger.error("Admissions staff invite failed", {
      label: "inviteAdmissionsStaff",
      code: safe.code,
      detail: safe.message,
    });
    if (safe.fieldErrors?.authProvisioned === "true" || safe.fieldErrors?.orphanAuthMayExist === "true") {
      return {
        ok: false,
        message:
          safe.message ||
          "The invitation may already exist for this email. Fix the reported issue, then retry — a duplicate Auth user will not be created.",
        fieldErrors: safe.fieldErrors,
      };
    }
    if (safe.code !== "INTERNAL_ERROR" && safe.message) {
      return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
    }
    return { ok: false, message: ADD_STAFF_FAILURE_MESSAGE, fieldErrors: safe.fieldErrors };
  }
}

export async function sendAdmissionsStaffPasswordResetAction(
  formData: FormData,
): Promise<AdmissionsActionResult> {
  try {
    const result = await sendAdmissionsStaffPasswordReset(
      formObject(formData),
      String(formData.get("institutionId") ?? ""),
    );
    revalidatePath(TEAM_PATH);
    return { ok: true, message: result.message };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions action failed", { label: "sendAdmissionsStaffPasswordReset" });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function listAdmissionsStaffHistoryAction(
  input: unknown,
): Promise<
  | { ok: true; items: Awaited<ReturnType<typeof listAdmissionsStaffHistory>>["items"] }
  | { ok: false; message: string }
> {
  try {
    const result = await listAdmissionsStaffHistory(input);
    return { ok: true, items: result.items };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

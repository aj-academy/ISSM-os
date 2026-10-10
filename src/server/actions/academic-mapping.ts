"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createInitialEnrolment, progressStudentEnrolment } from "@/server/services/academic-mapping/enrolments";
import { createFacultyAssignment, endFacultyAssignment } from "@/server/services/academic-mapping/assignments";
import { applyPendingImportMapping } from "@/server/services/academic-mapping/pending-mapping";
import {
  assignFacultyCoordinatorToExistingUser,
  provisionFacultyCoordinator,
} from "@/server/services/academic-mapping/coordinators";
import { assignCoordinatorScope, updateCoordinatorScope } from "@/server/services/academic-mapping/scopes";
import {
  inviteAcademicsStaff,
  setAcademicsStaffStatus,
} from "@/server/services/academic-mapping/staff-invite";
import type { AcademicsStaffScopeInput } from "@/types/academics-staff";

export type MappingActionResult =
  | { ok: true; message: string; outcome?: "INVITATION_CREATED" | "ACCESS_ASSIGNED" }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return Object.fromEntries(formData.entries());
}

async function run(label: string, paths: string[], work: () => Promise<unknown>): Promise<MappingActionResult> {
  try {
    await work();
    for (const path of paths) revalidatePath(path);
    return { ok: true, message: label };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academic mapping action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createEnrolmentAction(formData: FormData) {
  const studentId = String(formData.get("studentProfileId") ?? "");
  return run("Enrolment assigned.", [`/academics/admin/students/${studentId}/academic`, "/academics/coordinator/enrolments"], () =>
    createInitialEnrolment(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function progressEnrolmentAction(formData: FormData) {
  const studentId = String(formData.get("studentProfileId") ?? "");
  return run("Student progressed.", [`/academics/admin/students/${studentId}/academic`, "/academics/coordinator/enrolments"], () =>
    progressStudentEnrolment(formObject(formData)),
  );
}

export async function createAssignmentAction(formData: FormData) {
  return run("Faculty assignment created.", ["/academics/admin/mappings", "/academics/coordinator/mappings"], () =>
    createFacultyAssignment(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function endAssignmentAction(formData: FormData) {
  return run("Faculty assignment ended.", ["/academics/admin/mappings", "/academics/coordinator/mappings"], () =>
    endFacultyAssignment(formObject(formData)),
  );
}

export async function applyPendingMappingAction(formData: FormData) {
  return run("Pending academic mapping applied.", ["/academics/admin/pending-mappings"], () =>
    applyPendingImportMapping(formObject(formData)),
  );
}

export async function assignScopeAction(formData: FormData) {
  return run("Coordinator scope assigned.", ["/academics/admin/scopes"], () =>
    assignCoordinatorScope(formObject(formData)),
  );
}

export async function updateScopeAction(formData: FormData) {
  return run("Coordinator scope updated.", ["/academics/admin/scopes"], () =>
    updateCoordinatorScope(String(formData.get("id")), formObject(formData)),
  );
}

export async function provisionFacultyCoordinatorAction(input: {
  fullName: string;
  email: string;
  phone?: string | null;
}): Promise<MappingActionResult> {
  return run("Faculty Coordinator added successfully.", ["/academics/admin/scopes"], () =>
    provisionFacultyCoordinator(input),
  );
}

export async function assignFacultyCoordinatorAction(userId: string): Promise<MappingActionResult> {
  return run("Faculty Coordinator assigned successfully.", ["/academics/admin/scopes"], () =>
    assignFacultyCoordinatorToExistingUser(userId),
  );
}

export async function inviteAcademicsStaffAction(input: {
  fullName: string;
  email: string;
  phone?: string | null;
  role: string;
  scopes: AcademicsStaffScopeInput[];
}): Promise<MappingActionResult> {
  try {
    const result = await inviteAcademicsStaff(input);
    revalidatePath("/academics/admin/scopes");
    revalidatePath("/academics/admin/faculty");
    if (result.outcome === "ACCESS_ASSIGNED") {
      return {
        ok: true,
        message: "Academics access assigned successfully.",
        outcome: "ACCESS_ASSIGNED",
      };
    }
    return {
      ok: true,
      message: "Invitation created successfully.",
      outcome: "INVITATION_CREATED",
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics staff invite failed");
      return { ok: false, message: "Unable to create invitation. Please try again." };
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function setAcademicsStaffStatusAction(input: {
  userId: string;
  status: "ACTIVE" | "INACTIVE";
}): Promise<MappingActionResult> {
  return run(
    input.status === "ACTIVE" ? "User activated successfully." : "User deactivated successfully.",
    ["/academics/admin/scopes"],
    () => setAcademicsStaffStatus(input),
  );
}

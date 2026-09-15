"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createInitialEnrolment, progressStudentEnrolment } from "@/server/services/academic-mapping/enrolments";
import { createFacultyAssignment, endFacultyAssignment } from "@/server/services/academic-mapping/assignments";
import { applyPendingImportMapping } from "@/server/services/academic-mapping/pending-mapping";
import { assignCoordinatorScope, updateCoordinatorScope } from "@/server/services/academic-mapping/scopes";

export type MappingActionResult =
  | { ok: true; message: string }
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
  return run("Enrolment assigned.", [`/academics/super-admin/students/${studentId}/academic`, "/academics/coordinator/enrolments"], () =>
    createInitialEnrolment(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function progressEnrolmentAction(formData: FormData) {
  const studentId = String(formData.get("studentProfileId") ?? "");
  return run("Student progressed.", [`/academics/super-admin/students/${studentId}/academic`, "/academics/coordinator/enrolments"], () =>
    progressStudentEnrolment(formObject(formData)),
  );
}

export async function createAssignmentAction(formData: FormData) {
  return run("Faculty assignment created.", ["/academics/super-admin/mappings", "/academics/coordinator/mappings"], () =>
    createFacultyAssignment(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function endAssignmentAction(formData: FormData) {
  return run("Faculty assignment ended.", ["/academics/super-admin/mappings", "/academics/coordinator/mappings"], () =>
    endFacultyAssignment(formObject(formData)),
  );
}

export async function applyPendingMappingAction(formData: FormData) {
  return run("Pending academic mapping applied.", ["/academics/super-admin/pending-mappings"], () =>
    applyPendingImportMapping(formObject(formData)),
  );
}

export async function assignScopeAction(formData: FormData) {
  return run("Coordinator scope assigned.", ["/academics/super-admin/scopes"], () =>
    assignCoordinatorScope(formObject(formData)),
  );
}

export async function updateScopeAction(formData: FormData) {
  return run("Coordinator scope updated.", ["/academics/super-admin/scopes"], () =>
    updateCoordinatorScope(String(formData.get("id")), formObject(formData)),
  );
}

"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  createStudent,
  setStudentStatus,
  updateOwnStudentProfile,
  updateStudent,
} from "@/server/services/student-management/students";

export type PeopleActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return Object.fromEntries(formData.entries());
}

async function run(
  label: string,
  work: () => Promise<unknown>,
  options?: { includeId?: boolean },
): Promise<PeopleActionResult> {
  try {
    const result = await work();
    revalidatePath("/academics/admin/students");
    revalidatePath("/academics/admin");
    const entityId =
      result && typeof result === "object" && "id" in result
        ? String((result as { id: string }).id)
        : undefined;
    if (entityId) {
      revalidatePath(`/academics/admin/students/${entityId}`);
    }
    const id = options?.includeId ? entityId : undefined;
    return { ok: true, message: label, id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Student action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createStudentAction(formData: FormData) {
  return run(
    "Student created.",
    () => createStudent(formObject(formData), String(formData.get("institutionId") ?? "")),
    { includeId: true },
  );
}

export async function updateStudentAction(formData: FormData) {
  return run("Student updated.", () => updateStudent(String(formData.get("id")), formObject(formData)));
}

export async function setStudentStatusAction(formData: FormData) {
  return run("Student status updated.", () => setStudentStatus(formObject(formData)));
}

export async function updateOwnStudentProfileAction(formData: FormData) {
  try {
    await updateOwnStudentProfile({
      mobile: String(formData.get("mobile") ?? ""),
    });
    revalidatePath("/student/profile");
    revalidatePath("/student");
    revalidatePath("/academics/student/profile");
    revalidatePath("/academics/student");
    return { ok: true as const, message: "Contact details saved." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return {
      ok: false as const,
      message: safe.message,
      fieldErrors: safe.fieldErrors,
    };
  }
}

"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  createFaculty,
  setFacultyStatus,
  updateFaculty,
  updateOwnFacultyProfile,
} from "@/server/services/faculty-management/faculty";

export type PeopleActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return Object.fromEntries(formData.entries());
}

async function run(label: string, work: () => Promise<unknown>): Promise<PeopleActionResult> {
  try {
    const result = await work();
    revalidatePath("/academics/admin/faculty");
    revalidatePath("/academics/admin");
    const entityId =
      result && typeof result === "object" && "id" in result
        ? String((result as { id: string }).id)
        : undefined;
    if (entityId) {
      revalidatePath(`/academics/admin/faculty/${entityId}`);
    }
    return { ok: true, message: label };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Faculty action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createFacultyAction(formData: FormData) {
  return run("Faculty member created.", () =>
    createFaculty(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateFacultyAction(formData: FormData) {
  return run("Faculty member updated.", () => updateFaculty(String(formData.get("id")), formObject(formData)));
}

export async function setFacultyStatusAction(formData: FormData) {
  return run("Faculty status updated.", () => setFacultyStatus(formObject(formData)));
}

export async function updateOwnFacultyProfileAction(formData: FormData) {
  try {
    await updateOwnFacultyProfile({
      fullName: String(formData.get("fullName") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      alternatePhone: String(formData.get("alternatePhone") ?? ""),
      personalEmail: String(formData.get("personalEmail") ?? ""),
      address: String(formData.get("address") ?? ""),
      qualifications: String(formData.get("qualifications") ?? ""),
      specialization: String(formData.get("specialization") ?? ""),
    });
    revalidatePath("/faculty/profile");
    revalidatePath("/faculty");
    revalidatePath("/academics/faculty/profile");
    revalidatePath("/academics/faculty");
    return { ok: true as const, message: "Personal information saved." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return {
      ok: false as const,
      message: safe.message,
      fieldErrors: safe.fieldErrors,
    };
  }
}

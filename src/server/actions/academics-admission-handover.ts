"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  activateAdmissionsStudentForAcademics,
  getAcademicsAdmissionsHandover,
} from "@/server/services/academic-mapping/admissions-handover";

export type AcademicsAdmissionHandoverActionResult =
  | {
      ok: true;
      message: string;
      studentProfileId?: string;
      alreadyCompleted?: boolean;
    }
  | { ok: false; message: string };

export async function activateAdmissionsStudentForAcademicsAction(input: {
  confirmationId: string;
}): Promise<AcademicsAdmissionHandoverActionResult> {
  try {
    const result = await activateAdmissionsStudentForAcademics({
      confirmationId: input.confirmationId,
    });
    revalidatePath("/academics/admin/students");
    revalidatePath("/academics/admin/students/handover");
    if (result.studentProfileId) {
      revalidatePath(`/academics/admin/students/${result.studentProfileId}`);
    }
    return {
      ok: true,
      message: result.alreadyCompleted
        ? "Student is already active in Academics."
        : "Student activated in Academics successfully.",
      studentProfileId: result.studentProfileId,
      alreadyCompleted: result.alreadyCompleted,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics admissions handover activation failed");
    }
    return { ok: false, message: safe.message };
  }
}

export async function getAcademicsAdmissionsHandoverAction(input: {
  confirmationId: string;
}): Promise<
  | { ok: true; detail: Awaited<ReturnType<typeof getAcademicsAdmissionsHandover>> }
  | { ok: false; message: string }
> {
  try {
    const detail = await getAcademicsAdmissionsHandover(input.confirmationId);
    return { ok: true, detail };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  activateAdmissionsStudentForAcademics,
  getAcademicsAdmissionsHandover,
  updateConfirmedStudentAwardingUniversity,
} from "@/server/services/academic-mapping/admissions-handover";
import type { AcademicsAdmissionHandoverActivateInput } from "@/types/academics-admission-handover";

export type AcademicsAdmissionHandoverActionResult =
  | {
      ok: true;
      message: string;
      studentProfileId?: string;
      alreadyCompleted?: boolean;
    }
  | { ok: false; message: string };

export async function activateAdmissionsStudentForAcademicsAction(
  input: AcademicsAdmissionHandoverActivateInput,
): Promise<AcademicsAdmissionHandoverActionResult> {
  try {
    const result = await activateAdmissionsStudentForAcademics({
      confirmationId: input.confirmationId,
      userId: input.userId,
      campusId: input.campusId,
      houseId: input.houseId,
      batchId: input.batchId,
      semesterId: input.semesterId,
      sectionId: input.sectionId,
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
        : "Student enrolled and activated in Academics.",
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

export async function updateConfirmedStudentAwardingUniversityAction(input: {
  confirmationId: string;
  awardingUniversityId: string;
  reason: string;
  clientRequestId?: string | null;
}): Promise<AcademicsAdmissionHandoverActionResult> {
  try {
    await updateConfirmedStudentAwardingUniversity(input);
    revalidatePath("/academics/admin/students/handover");
    revalidatePath("/academics/admin/students");
    return { ok: true, message: "Awarding university updated." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

export async function getAcademicsAdmissionsHandoverAction(input: {
  confirmationId: string;
  campusId?: string | null;
}): Promise<
  | { ok: true; detail: Awaited<ReturnType<typeof getAcademicsAdmissionsHandover>> }
  | { ok: false; message: string }
> {
  try {
    const detail = await getAcademicsAdmissionsHandover(input.confirmationId, {
      campusId: input.campusId,
    });
    return { ok: true, detail };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}

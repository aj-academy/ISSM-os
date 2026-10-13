"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { getCampusTransferSetup } from "@/server/services/campuses/transfer-allocation";
import {
  completeStudentCampusTransfer,
  transferStudentCampus,
} from "@/server/services/campuses/transfer";

function refreshTransferSurfaces(studentProfileId?: string) {
  revalidatePath("/academics/admin/students");
  revalidatePath("/academics/admin/students/transfers");
  revalidatePath("/admissions/confirmed");
  if (studentProfileId) {
    revalidatePath(`/academics/admin/students/${studentProfileId}`);
  }
}

export async function transferStudentCampusAction(input: {
  studentProfileId: string;
  toCampusId: string;
  effectiveOn: string;
  reason: string;
  note?: string | null;
}) {
  try {
    const result = await transferStudentCampus(input);
    refreshTransferSurfaces(result.studentProfileId);
    return { ok: true as const, transferId: result.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message };
  }
}

export async function getCampusTransferSetupAction(transferId: string) {
  try {
    const setup = await getCampusTransferSetup(transferId);
    return { ok: true as const, setup };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message };
  }
}

export async function completeStudentCampusTransferAction(input: {
  transferId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  houseId: string;
}) {
  try {
    const result = await completeStudentCampusTransfer(input);
    refreshTransferSurfaces(result.studentProfileId);
    return { ok: true as const, transferId: result.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message };
  }
}

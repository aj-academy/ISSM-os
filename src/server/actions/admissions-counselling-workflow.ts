"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError, type AppErrorCode } from "@/lib/errors/app-error";
import {
  markOfferPhysicallyPrinted,
  recordExternalBookingAcknowledgement,
  recordPhysicalOfferAcceptance,
} from "@/server/services/admissions/counselling-workflow";

type Failure = {
  ok: false;
  message: string;
  code: AppErrorCode;
};

function failure(error: unknown): Failure {
  const safe = toSafeClientError(error);
  return { ok: false, message: safe.message, code: safe.code };
}

export async function recordExternalBookingAcknowledgementAction(input: {
  applicationId: string;
  remarks: string;
}) {
  try {
    const result = await recordExternalBookingAcknowledgement(input);
    revalidatePath(`/admissions/applications/${input.applicationId}`);
    revalidatePath("/admissions/fees");
    revalidatePath("/admissions/counselling");
    revalidatePath("/admissions/confirmed");
    return {
      ok: true as const,
      message: "External booking completion acknowledged. Admission can now be confirmed.",
      result,
    };
  } catch (error) {
    return failure(error);
  }
}

export async function recordPhysicalOfferAcceptanceAction(input: {
  offerId: string;
  applicationId: string;
  remarks: string;
}) {
  try {
    const result = await recordPhysicalOfferAcceptance({
      offerId: input.offerId,
      remarks: input.remarks,
    });
    revalidatePath(`/admissions/applications/${input.applicationId}`);
    revalidatePath("/admissions/counselling");
    revalidatePath("/admissions/offers");
    return {
      ok: true as const,
      message: "Physical offer acceptance recorded.",
      result,
    };
  } catch (error) {
    return failure(error);
  }
}

export async function markOfferPhysicallyPrintedAction(input: {
  offerId: string;
  applicationId: string;
}) {
  try {
    const result = await markOfferPhysicallyPrinted(input.offerId);
    revalidatePath(`/admissions/applications/${input.applicationId}`);
    return { ok: true as const, result };
  } catch (error) {
    return failure(error);
  }
}

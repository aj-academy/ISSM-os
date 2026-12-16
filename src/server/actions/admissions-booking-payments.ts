"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError, type AppErrorCode } from "@/lib/errors/app-error";
import {
  markOfferPhysicallyPrinted,
  recordBookingPayment,
  recordPhysicalOfferAcceptance,
  verifyBookingPayment,
  type BookingPaymentMode,
} from "@/server/services/admissions/booking-payments";

type Failure = {
  ok: false;
  message: string;
  code: AppErrorCode;
};

function failure(error: unknown): Failure {
  const safe = toSafeClientError(error);
  return { ok: false, message: safe.message, code: safe.code };
}

export async function recordBookingPaymentAction(input: {
  applicationId: string;
  amountReceived: number;
  paymentDate: string;
  paymentMode: BookingPaymentMode;
  transactionReference: string;
  receiptReference?: string | null;
  currencyCode?: string | null;
  remarks?: string | null;
}) {
  try {
    const result = await recordBookingPayment(input);
    revalidatePath(`/admissions/applications/${input.applicationId}`);
    revalidatePath("/admissions/fees");
    revalidatePath("/admissions/counselling");
    return {
      ok: true as const,
      message: "Booking payment recorded and queued for designated verification.",
      result,
    };
  } catch (error) {
    return failure(error);
  }
}

export async function verifyBookingPaymentAction(input: {
  paymentId: string;
  applicationId: string;
  decision: "VERIFIED" | "REJECTED";
  remarks: string;
  reconciliationSource?: string | null;
}) {
  try {
    const result = await verifyBookingPayment({
      paymentId: input.paymentId,
      decision: input.decision,
      remarks: input.remarks,
      reconciliationSource: input.reconciliationSource,
    });
    revalidatePath(`/admissions/applications/${input.applicationId}`);
    revalidatePath("/admissions/fees");
    revalidatePath("/admissions/counselling");
    revalidatePath("/admissions/confirmed");
    return {
      ok: true as const,
      message:
        input.decision === "VERIFIED"
          ? "Booking payment verified."
          : "Booking payment rejected.",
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

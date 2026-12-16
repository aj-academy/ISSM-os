import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type BookingPaymentMode =
  | "UPI"
  | "BANK_TRANSFER"
  | "CARD"
  | "CASH"
  | "CHEQUE"
  | "DD"
  | "ONLINE_GATEWAY"
  | "OTHER";

export type BookingPaymentVerificationStatus =
  | "PENDING_VERIFICATION"
  | "VERIFIED"
  | "REJECTED";

export type AdmissionBookingPaymentRow = {
  id: string;
  applicationId: string;
  requiredAmount: number;
  amountReceived: number;
  currencyCode: string;
  paymentDate: string;
  paymentMode: BookingPaymentMode;
  transactionReference: string;
  receiptReference: string | null;
  verificationStatus: BookingPaymentVerificationStatus;
  verifiedBy: string | null;
  verifiedAt: string | null;
  verificationRemarks: string | null;
  reconciliationSource: string | null;
  recordedBy: string;
  recordedAt: string;
};

export type BookingPaymentSummary = {
  requiredAmount: number;
  currencyCode: string;
  verifiedTotal: number;
  pendingTotal: number;
  verifiedCount: number;
  satisfied: boolean;
  canVerify: boolean;
  payments: AdmissionBookingPaymentRow[];
};

export async function listApplicationBookingPayments(
  applicationId: string,
): Promise<BookingPaymentSummary> {
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const [appRes, paymentsRes, canVerifyRes] = await Promise.all([
    supabase
      .from("admission_applications")
      .select("id, admission_program_offering_id")
      .eq("id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    supabase
      .from("admission_booking_payments")
      .select(
        "id, application_id, required_amount, amount_received, currency_code, payment_date, payment_mode, transaction_reference, receipt_reference, verification_status, verified_by, verified_at, verification_remarks, reconciliation_source, recorded_by, recorded_at",
      )
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .order("recorded_at", { ascending: false }),
    supabase.rpc("is_admissions_booking_payment_verifier"),
  ]);

  let requiredAmount = 0;
  let currencyCode = "INR";
  const offeringId = (appRes.data as { admission_program_offering_id?: string } | null)
    ?.admission_program_offering_id;
  if (offeringId) {
    const { data: offering } = await supabase
      .from("admission_program_offerings")
      .select("required_booking_amount, booking_currency_code" as "id")
      .eq("id", offeringId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    const o = offering as { required_booking_amount?: number; booking_currency_code?: string } | null;
    if (o) {
      requiredAmount = Number(o.required_booking_amount ?? 0);
      currencyCode = o.booking_currency_code ?? "INR";
    }
  }

  const payments: AdmissionBookingPaymentRow[] = (
    (paymentsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((row) => ({
    id: String(row.id),
    applicationId: String(row.application_id),
    requiredAmount: Number(row.required_amount ?? 0),
    amountReceived: Number(row.amount_received ?? 0),
    currencyCode: String(row.currency_code ?? "INR"),
    paymentDate: String(row.payment_date ?? ""),
    paymentMode: String(row.payment_mode ?? "OTHER") as BookingPaymentMode,
    transactionReference: String(row.transaction_reference ?? ""),
    receiptReference: (row.receipt_reference as string | null) ?? null,
    verificationStatus: String(
      row.verification_status ?? "PENDING_VERIFICATION",
    ) as BookingPaymentVerificationStatus,
    verifiedBy: (row.verified_by as string | null) ?? null,
    verifiedAt: (row.verified_at as string | null) ?? null,
    verificationRemarks: (row.verification_remarks as string | null) ?? null,
    reconciliationSource: (row.reconciliation_source as string | null) ?? null,
    recordedBy: String(row.recorded_by ?? ""),
    recordedAt: String(row.recorded_at ?? ""),
  }));

  const verifiedPayments = payments.filter((p) => p.verificationStatus === "VERIFIED");
  const verifiedTotal = verifiedPayments.reduce((sum, p) => sum + p.amountReceived, 0);
  const pendingTotal = payments
    .filter((p) => p.verificationStatus === "PENDING_VERIFICATION")
    .reduce((sum, p) => sum + p.amountReceived, 0);

  const satisfied =
    requiredAmount > 0
      ? verifiedPayments.length > 0 && verifiedTotal >= requiredAmount
      : verifiedPayments.length > 0;

  return {
    requiredAmount,
    currencyCode,
    verifiedTotal,
    pendingTotal,
    verifiedCount: verifiedPayments.length,
    satisfied,
    canVerify: Boolean(canVerifyRes.data),
    payments,
  };
}

export async function recordBookingPayment(input: {
  applicationId: string;
  amountReceived: number;
  paymentDate: string;
  paymentMode: BookingPaymentMode;
  transactionReference: string;
  receiptReference?: string | null;
  currencyCode?: string | null;
  remarks?: string | null;
}) {
  await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("record_admission_booking_payment", {
    p_application_id: input.applicationId,
    p_amount_received: input.amountReceived,
    p_payment_date: input.paymentDate,
    p_payment_mode: input.paymentMode,
    p_transaction_reference: input.transactionReference,
    p_receipt_reference: input.receiptReference ?? null,
    p_currency_code: input.currencyCode ?? null,
    p_remarks: input.remarks ?? null,
  });
  if (error) {
    if (error.message?.includes("ADMISSIONS_FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "You are not authorized to record a booking payment for this application.");
    }
    if (error.message?.includes("ADMISSIONS_VALIDATION")) {
      throw new AppError("VALIDATION_ERROR", error.message.replace(/^ADMISSIONS_VALIDATION:\s*/i, ""));
    }
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "This transaction reference has already been recorded.");
    }
    logger.error("Booking payment record failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to record booking payment.");
  }
  return data;
}

export async function verifyBookingPayment(input: {
  paymentId: string;
  decision: "VERIFIED" | "REJECTED";
  remarks: string;
  reconciliationSource?: string | null;
}) {
  await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("verify_admission_booking_payment", {
    p_payment_id: input.paymentId,
    p_decision: input.decision,
    p_remarks: input.remarks,
    p_reconciliation_source: input.reconciliationSource ?? "MANUAL_DESIGNATED_VERIFIER",
  });
  if (error) {
    if (error.message?.includes("ADMISSIONS_FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "Designated booking payment verification authority is required.");
    }
    if (error.message?.includes("ADMISSIONS_VALIDATION")) {
      throw new AppError("VALIDATION_ERROR", error.message.replace(/^ADMISSIONS_VALIDATION:\s*/i, ""));
    }
    logger.error("Booking payment verification failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to verify booking payment.");
  }
  return data;
}

export async function recordPhysicalOfferAcceptance(input: {
  offerId: string;
  remarks: string;
}) {
  await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("record_physical_offer_acceptance", {
    p_offer_id: input.offerId,
    p_remarks: input.remarks,
  });
  if (error) {
    if (error.message?.includes("ADMISSIONS_FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "You are not authorized to record physical acceptance for this offer.");
    }
    if (error.message?.includes("ADMISSIONS_VALIDATION")) {
      throw new AppError("VALIDATION_ERROR", error.message.replace(/^ADMISSIONS_VALIDATION:\s*/i, ""));
    }
    logger.error("Physical offer acceptance failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to record physical offer acceptance.");
  }
  return data;
}

export async function markOfferPhysicallyPrinted(offerId: string) {
  await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("mark_offer_physically_printed", {
    p_offer_id: offerId,
  });
  if (error) {
    if (error.message?.includes("ADMISSIONS_FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "Not authorized to print this offer.");
    }
    throw new AppError("INTERNAL_ERROR", "Unable to record physical print.");
  }
  return data;
}

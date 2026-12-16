import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type ExternalBookingAcknowledgement = {
  acknowledged: boolean;
  acknowledgedAt: string | null;
  remarks: string | null;
  feeDiscussionCompleted: boolean;
};

export async function getExternalBookingAcknowledgement(
  applicationId: string,
): Promise<ExternalBookingAcknowledgement> {
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data } = await supabase
    .from("admission_fee_discussions")
    .select(
      "status, external_booking_acknowledged, external_booking_acknowledged_at, external_booking_remarks" as "status",
    )
    .eq("application_id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  const row = data as {
    status?: string;
    external_booking_acknowledged?: boolean;
    external_booking_acknowledged_at?: string | null;
    external_booking_remarks?: string | null;
  } | null;

  return {
    acknowledged: Boolean(row?.external_booking_acknowledged),
    acknowledgedAt: row?.external_booking_acknowledged_at ?? null,
    remarks: row?.external_booking_remarks ?? null,
    feeDiscussionCompleted: row?.status === "COMPLETED",
  };
}

export async function recordExternalBookingAcknowledgement(input: {
  applicationId: string;
  remarks: string;
}) {
  await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("record_external_booking_acknowledgement", {
    p_application_id: input.applicationId,
    p_remarks: input.remarks,
  });
  if (error) {
    if (error.message?.includes("ADMISSIONS_FORBIDDEN")) {
      throw new AppError(
        "FORBIDDEN",
        "You are not authorized to acknowledge external booking for this application.",
      );
    }
    if (error.message?.includes("ADMISSIONS_VALIDATION")) {
      throw new AppError("VALIDATION_ERROR", error.message.replace(/^ADMISSIONS_VALIDATION:\s*/i, ""));
    }
    logger.error("External booking acknowledgement failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to record external booking acknowledgement.");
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
      throw new AppError(
        "FORBIDDEN",
        "You are not authorized to record physical acceptance for this offer.",
      );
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

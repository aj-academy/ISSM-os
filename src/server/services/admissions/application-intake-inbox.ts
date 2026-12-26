import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import {
  INTAKE_INBOX_RESULTS,
  extractRetryIdentity,
  type IntakeInboxResult,
  type RetryIdentity,
} from "@/lib/admissions/intake-receipt-retry";
import { isUuid } from "@/lib/admissions/offering-resolution";
import { requireAdmissionsApplicationsWriter } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  processAdmissionApplicationIntake,
  saveAdmissionApplicationIntakeReceipt,
  type AdmissionApplicationIntakeChannel,
} from "@/server/services/admissions/application-intake";

export type ApplicationIntakeInboxItem = {
  id: string;
  channel: AdmissionApplicationIntakeChannel;
  result: IntakeInboxResult;
  reason: string | null;
  externalSubmissionId: string | null;
  createdAt: string;
  identity: RetryIdentity;
};

export async function listApplicationIntakeInbox(
  limit = 100,
): Promise<ApplicationIntakeInboxItem[]> {
  if (!isPublicSupabaseConfigured()) return [];
  const ctx = await requireAdmissionsApplicationsWriter();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_application_intake_receipts")
    .select("id, channel, result, reason, external_submission_id, payload, created_at")
    .eq("institution_id", ctx.session.user.institution_id)
    .in("result", [...INTAKE_INBOX_RESULTS])
    .is("application_id", null)
    .is("resolved_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new AppError("INTERNAL_ERROR");

  return (data ?? []).map((row) => ({
    id: row.id as string,
    channel: row.channel as AdmissionApplicationIntakeChannel,
    result: row.result as IntakeInboxResult,
    reason: (row.reason as string | null) ?? null,
    externalSubmissionId: (row.external_submission_id as string | null) ?? null,
    createdAt: row.created_at as string,
    identity: extractRetryIdentity(row.payload),
  }));
}

export type RetryIntakeReceiptResult =
  | { ok: true; applicationId: string; applicationNumber: string | null }
  | { ok: false; message: string };

/**
 * Re-runs canonical intake for a failed receipt after an admin picks the offering.
 * The same receipt row is updated (not duplicated) and marked resolved on success.
 */
export async function retryApplicationIntakeReceipt(input: {
  receiptId: string;
  offeringId: string;
}): Promise<RetryIntakeReceiptResult> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = ctx.session.user.institution_id;

  if (!isUuid(input.receiptId)) return { ok: false, message: "Receipt was not found." };
  if (!isUuid(input.offeringId)) return { ok: false, message: "Choose an OPEN offering." };

  const service = createServiceRoleClient();
  const { data: receipt } = await service
    .from("admission_application_intake_receipts")
    .select("id, channel, result, external_submission_id, idempotency_key, payload, application_id")
    .eq("id", input.receiptId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  if (!receipt) return { ok: false, message: "Receipt was not found." };
  if (
    receipt.application_id ||
    !(INTAKE_INBOX_RESULTS as readonly string[]).includes(receipt.result as string)
  ) {
    return { ok: false, message: "This receipt is not awaiting retry." };
  }

  const identity = extractRetryIdentity(receipt.payload);
  const channel = receipt.channel as AdmissionApplicationIntakeChannel;
  const payload = {
    ...((receipt.payload as Record<string, unknown> | null) ?? {}),
    _retry: { offeringId: input.offeringId, by: ctx.session.user.id },
  };

  const result = await processAdmissionApplicationIntake({
    institutionId,
    channel,
    firstName: identity.firstName,
    lastName: identity.lastName,
    email: identity.email,
    mobile: identity.mobile,
    dateOfBirth: identity.dateOfBirth,
    admissionProgramOfferingId: input.offeringId,
    externalSubmissionId: (receipt.external_submission_id as string | null) ?? null,
    idempotencyKey: (receipt.idempotency_key as string | null) ?? null,
    payload,
    submit: true,
    actorUserId: ctx.session.user.id,
    allowMissingEmail: channel === "BULK_IMPORT",
    retryReceiptId: receipt.id as string,
  });

  if (result.outcome === "INVALID" || !result.applicationId) {
    await saveAdmissionApplicationIntakeReceipt({
      institutionId,
      channel,
      receiptId: receipt.id as string,
      result: "INVALID",
      reason: result.reason ?? "INVALID",
      payload,
    });
    return { ok: false, message: result.reason ?? "Retry failed." };
  }

  await service
    .from("admission_application_intake_receipts")
    .update({
      resolved_at: new Date().toISOString(),
      resolved_by: ctx.session.user.id,
      resolution_notes: `Retried with offering ${input.offeringId}`,
    })
    .eq("id", receipt.id as string)
    .eq("institution_id", institutionId);

  return {
    ok: true,
    applicationId: result.applicationId,
    applicationNumber: result.applicationNumber,
  };
}

"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";

export type ManualEmailComposerActionResult =
  | { ok: true; message: string; draftId?: string; jobId?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function revalidateRecordPaths(input: {
  leadId?: string | null;
  applicationId?: string | null;
}) {
  revalidatePath("/admissions/leads");
  revalidatePath("/admissions/applications");
  revalidatePath("/admissions/automation/operations");
  revalidatePath("/admissions/communications/email-campaigns");
  revalidatePath("/admissions/communications/email-automation");
  if (input.leadId) revalidatePath(`/admissions/leads/${input.leadId}`);
  if (input.applicationId) revalidatePath(`/admissions/applications/${input.applicationId}`);
}

export async function queueManualCustomEmailAction(input: {
  moduleCode?: "ADMISSIONS" | "ACADEMICS" | "PLACEMENTS";
  leadId?: string | null;
  applicationId?: string | null;
  studentUserId?: string | null;
  employerId?: string | null;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  bodyText: string;
  bodyHtml?: string | null;
  draftId?: string | null;
  clientRequestId: string;
  messageClass?: "TRANSACTIONAL" | "PROMOTIONAL";
  marketingConsentGranted?: boolean | null;
}): Promise<ManualEmailComposerActionResult> {
  try {
    const { queueManualCustomEmail } = await import(
      "@/server/services/admissions/communications/manual-custom-email"
    );
    const job = await queueManualCustomEmail({
      moduleCode: input.moduleCode,
      leadId: input.leadId,
      applicationId: input.applicationId,
      studentUserId: input.studentUserId,
      employerId: input.employerId,
      to: input.to,
      cc: input.cc,
      bcc: input.bcc,
      subject: input.subject,
      bodyText: input.bodyText,
      bodyHtml: input.bodyHtml,
      draftId: input.draftId,
      clientRequestId: input.clientRequestId,
      messageClass: input.messageClass,
      marketingConsentGranted: input.marketingConsentGranted,
    });
    revalidateRecordPaths({ leadId: input.leadId, applicationId: input.applicationId });
    return {
      ok: true,
      message: "Custom email queued for the hosted communication worker.",
      jobId: job.id,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveManualEmailDraftAction(input: {
  draftId?: string | null;
  moduleCode?: "ADMISSIONS" | "ACADEMICS" | "PLACEMENTS";
  leadId?: string | null;
  applicationId?: string | null;
  studentUserId?: string | null;
  employerId?: string | null;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  bodyText: string;
  bodyHtml?: string | null;
}): Promise<ManualEmailComposerActionResult> {
  try {
    const { saveInstitutionEmailDraft } = await import(
      "@/server/services/admissions/communications/manual-custom-email"
    );
    const draft = await saveInstitutionEmailDraft(input);
    return {
      ok: true,
      message: "Draft saved.",
      draftId: String(draft.id),
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function discardManualEmailDraftAction(
  draftId: string,
  moduleCode: "ADMISSIONS" | "ACADEMICS" | "PLACEMENTS" = "ADMISSIONS",
): Promise<ManualEmailComposerActionResult> {
  try {
    const { discardInstitutionEmailDraft } = await import(
      "@/server/services/admissions/communications/manual-custom-email"
    );
    await discardInstitutionEmailDraft(draftId, moduleCode);
    return { ok: true, message: "Draft discarded." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function uploadManualEmailAttachmentAction(input: {
  draftId: string;
  fileName: string;
  contentType: string;
  base64: string;
}): Promise<ManualEmailComposerActionResult> {
  try {
    const { requireAdmissionsUser } = await import("@/server/authz/admissions");
    const ctx = await requireAdmissionsUser();
    const { uploadManualEmailAttachment } = await import(
      "@/server/services/email/manual-attachments"
    );
    const bytes = Buffer.from(input.base64, "base64");
    const row = await uploadManualEmailAttachment({
      institutionId: ctx.session.user.institution_id,
      actorUserId: ctx.session.user.id,
      draftId: input.draftId,
      fileName: input.fileName,
      contentType: input.contentType,
      bytes,
    });
    return {
      ok: true,
      message: `Attachment ${row.filename} uploaded (${row.scan_status}).`,
      draftId: input.draftId,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

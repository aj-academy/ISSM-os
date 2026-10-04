"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createApplicationInvitation } from "@/server/services/admissions/application-invitations";
import {
  getStudentApplicationByToken,
  saveStudentApplicationDraft,
  startStudentApplicationFromInvite,
  submitStudentApplication,
} from "@/server/services/admissions/student-application";

export type StudentApplyActionResult =
  | {
      ok: true;
      message: string;
      applicationId?: string;
      applicationNumber?: string;
      status?: string;
      applyUrl?: string;
      invitationId?: string;
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export async function inviteLeadToApplyAction(formData: FormData): Promise<StudentApplyActionResult> {
  try {
    const result = await createApplicationInvitation({
      leadId: String(formData.get("leadId") ?? "") || null,
      admissionProgramOfferingId: String(formData.get("offeringId") ?? "") || null,
      email: String(formData.get("email") ?? "") || null,
      expiresInHours: Number(formData.get("expiresInHours") ?? 72) || 72,
    });
    revalidatePath("/admissions/leads");
    if (formData.get("leadId")) {
      revalidatePath(`/admissions/leads/${String(formData.get("leadId"))}`);
    }
    return {
      ok: true,
      message: "Application invitation created.",
      applyUrl: result.applyUrl,
      invitationId: result.invitationId,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions invite-to-apply failed", { label: "inviteLeadToApply" });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function startStudentApplyAction(formData: FormData): Promise<StudentApplyActionResult> {
  try {
    const session = await startStudentApplicationFromInvite({
      token: String(formData.get("token") ?? ""),
      firstName: String(formData.get("firstName") ?? ""),
      middleName: String(formData.get("middleName") ?? "") || null,
      lastName: String(formData.get("lastName") ?? ""),
      email: String(formData.get("email") ?? "") || null,
      mobile: String(formData.get("mobile") ?? ""),
      dateOfBirth: String(formData.get("dateOfBirth") ?? "") || null,
      offeringId: String(formData.get("offeringId") ?? "") || null,
    });
    return {
      ok: true,
      message: session.readOnly ? "Application already submitted." : "Application started.",
      applicationId: session.applicationId,
      applicationNumber: session.applicationNumber,
      status: session.status,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveStudentApplyDraftAction(formData: FormData): Promise<StudentApplyActionResult> {
  try {
    const session = await saveStudentApplicationDraft({
      token: String(formData.get("token") ?? ""),
      applicationId: String(formData.get("applicationId") ?? ""),
      firstName: String(formData.get("firstName") ?? ""),
      middleName: String(formData.get("middleName") ?? "") || null,
      lastName: String(formData.get("lastName") ?? ""),
      email: String(formData.get("email") ?? "") || null,
      mobile: String(formData.get("mobile") ?? ""),
      dateOfBirth: String(formData.get("dateOfBirth") ?? "") || null,
    });
    return {
      ok: true,
      message: "Draft saved.",
      applicationId: session.applicationId,
      applicationNumber: session.applicationNumber,
      status: session.status,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function submitStudentApplyAction(formData: FormData): Promise<StudentApplyActionResult> {
  try {
    const session = await submitStudentApplication({
      token: String(formData.get("token") ?? ""),
      applicationId: String(formData.get("applicationId") ?? ""),
      email: String(formData.get("email") ?? "") || null,
    });
    revalidatePath("/admissions/applications");
    revalidatePath("/admissions/leads");
    revalidatePath("/admissions/dashboard");
    return {
      ok: true,
      message: "Application submitted successfully.",
      applicationId: session.applicationId,
      applicationNumber: session.applicationNumber,
      status: session.status,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function loadStudentApplySessionAction(token: string) {
  try {
    return { ok: true as const, data: await getStudentApplicationByToken(token) };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false as const, message: safe.message };
  }
}

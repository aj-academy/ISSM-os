"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError, type AppErrorCode } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type {
  MetCreateAttemptResult,
  MetResolveResult,
  MetResultSummary,
} from "@/lib/admissions/met-runner";
import { recordAssessmentEvaluation } from "@/server/services/admissions/assessment-evaluation";
import {
  cancelMetAttempt,
  createMetAttemptAndInvite,
  getMetResultSummary,
  remintMetAttemptLink,
  rescheduleMetAttempt,
  resolveMetAttemptByToken,
  saveMetAnswer,
  recordMetMonitoringEvent,
  reviewMetMalpracticeAttempt,
  submitHtmlMetAttempt,
  submitMetAttempt,
  type SaveMetAnswerResult,
  type SubmitMetAttemptResult,
} from "@/server/services/admissions/met-runner";

type Failure = {
  ok: false;
  message: string;
  code: AppErrorCode;
  fieldErrors?: Record<string, string>;
};

function failure(error: unknown, label: string): Failure {
  const safe = toSafeClientError(error);
  if (safe.code === "INTERNAL_ERROR") {
    logger.error("Admissions MET runner action failed", { label });
  }
  return { ok: false, message: safe.message, code: safe.code, fieldErrors: safe.fieldErrors };
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

export type SendMetAttemptActionResult =
  | { ok: true; message: string; result: MetCreateAttemptResult }
  | Failure;

export async function sendMetAttemptAction(formData: FormData): Promise<SendMetAttemptActionResult> {
  try {
    const applicationId = String(formData.get("applicationId") ?? "");
    const result = await createMetAttemptAndInvite({
      applicationId,
      metTestId: String(formData.get("metTestId") ?? ""),
      availableFrom: String(formData.get("availableFrom") ?? "") || null,
      availableUntil: String(formData.get("availableUntil") ?? "") || null,
      templateId: String(formData.get("templateId") ?? "") || null,
      sendNow: String(formData.get("sendNow") ?? "") === "true",
      cancelActiveFirst: String(formData.get("cancelActiveFirst") ?? "") === "true",
      retestReason: String(formData.get("retestReason") ?? "") || null,
    });
    if (applicationId) revalidatePath(`/admissions/applications/${applicationId}`);
    revalidatePath("/admissions/assessments");
    return { ok: true, message: "MET attempt created.", result };
  } catch (error) {
    return failure(error, "sendMetAttempt");
  }
}

export type CancelMetAttemptActionResult =
  | { ok: true; message: string }
  | Failure;

export async function cancelMetAttemptAction(
  formData: FormData,
): Promise<CancelMetAttemptActionResult> {
  try {
    await cancelMetAttempt(String(formData.get("attemptId") ?? ""));
    const applicationId = String(formData.get("applicationId") ?? "");
    if (applicationId) revalidatePath(`/admissions/applications/${applicationId}`);
    return { ok: true, message: "MET attempt cancelled." };
  } catch (error) {
    return failure(error, "cancelMetAttempt");
  }
}

export type CopyMetAttemptLinkActionResult =
  | { ok: true; message: string; metUrl: string; tokenExpiresAt: string }
  | Failure;

export async function copyMetAttemptLinkAction(
  formData: FormData,
): Promise<CopyMetAttemptLinkActionResult> {
  try {
    const result = await remintMetAttemptLink(String(formData.get("attemptId") ?? ""));
    const applicationId = String(formData.get("applicationId") ?? "");
    if (applicationId) revalidatePath(`/admissions/applications/${applicationId}`);
    revalidatePath("/admissions/assessments");
    return {
      ok: true,
      message: "Secure candidate link ready. It is shown once; previous links stop working.",
      metUrl: result.metUrl,
      tokenExpiresAt: result.tokenExpiresAt,
    };
  } catch (error) {
    return failure(error, "copyMetAttemptLink");
  }
}

export type RescheduleMetAttemptActionResult =
  | { ok: true; message: string }
  | Failure;

export async function rescheduleMetAttemptAction(
  formData: FormData,
): Promise<RescheduleMetAttemptActionResult> {
  try {
    await rescheduleMetAttempt({
      attemptId: String(formData.get("attemptId") ?? ""),
      availableFrom: String(formData.get("availableFrom") ?? "") || null,
      availableUntil: String(formData.get("availableUntil") ?? "") || null,
      reason: String(formData.get("retestReason") ?? "") || null,
    });
    const applicationId = String(formData.get("applicationId") ?? "");
    if (applicationId) revalidatePath(`/admissions/applications/${applicationId}`);
    revalidatePath("/admissions/assessments");
    return { ok: true, message: "MET attempt rescheduled." };
  } catch (error) {
    return failure(error, "rescheduleMetAttempt");
  }
}

// ---------------------------------------------------------------------------
// Public (token holder). No staff session; the token is the credential.
// ---------------------------------------------------------------------------

export type StartMetAttemptActionResult =
  | { ok: true; result: MetResolveResult }
  | Failure;

export async function startMetAttemptAction(token: string): Promise<StartMetAttemptActionResult> {
  try {
    return { ok: true, result: await resolveMetAttemptByToken(token) };
  } catch (error) {
    return failure(error, "startMetAttempt");
  }
}

export type SaveMetAnswerActionResult =
  | ({ ok: true } & SaveMetAnswerResult)
  | Failure;

export async function saveMetAnswerAction(
  token: string,
  questionId: string,
  answer: string[],
): Promise<SaveMetAnswerActionResult> {
  try {
    return { ok: true, ...(await saveMetAnswer(token, questionId, answer)) };
  } catch (error) {
    return failure(error, "saveMetAnswer");
  }
}

export type SubmitMetAttemptActionResult =
  | ({ ok: true } & SubmitMetAttemptResult)
  | Failure;

export async function submitHtmlMetAttemptAction(
  token: string,
  payload: unknown,
): Promise<SubmitMetAttemptActionResult> {
  try {
    const result = await submitHtmlMetAttempt(token, payload);
    return { ok: true, ...result };
  } catch (error) {
    return failure(error, "submitHtmlMetAttempt");
  }
}

export async function recordMetMonitoringEventAction(token: string, eventType: string) {
  try {
    const incident = await recordMetMonitoringEvent(token, eventType);
    return { ok: true as const, incident };
  } catch (error) {
    return failure(error, "recordMetMonitoringEvent");
  }
}

export async function reviewMetMalpracticeAction(input: {
  attemptId: string;
  applicationId?: string;
  decision: "CLEARED" | "CONFIRMED_MALPRACTICE";
  remarks: string;
}) {
  try {
    const result = await reviewMetMalpracticeAttempt({
      attemptId: input.attemptId,
      decision: input.decision,
      remarks: input.remarks,
    });
    revalidatePath(`/admissions/assessments/attempts/${input.attemptId}`);
    if (input.applicationId) {
      revalidatePath(`/admissions/applications/${input.applicationId}`);
    }
    revalidatePath("/admissions/assessments");
    return {
      ok: true as const,
      message:
        input.decision === "CLEARED"
          ? "Attempt cleared after administrative review."
          : "Malpractice confirmed on attempt.",
      result,
    };
  } catch (error) {
    return failure(error, "reviewMetMalpractice");
  }
}

export async function submitMetAttemptAction(
  token: string,
  auto = false,
): Promise<SubmitMetAttemptActionResult> {
  try {
    const result = await submitMetAttempt(token, { auto: auto === true });
    return { ok: true, ...result };
  } catch (error) {
    return failure(error, "submitMetAttempt");
  }
}

export type MetResultActionResult =
  | { ok: true; summary: MetResultSummary }
  | Failure;

export async function getMetResultSummaryAction(token: string): Promise<MetResultActionResult> {
  try {
    return { ok: true, summary: await getMetResultSummary(token) };
  } catch (error) {
    return failure(error, "getMetResultSummary");
  }
}

export async function recordAssessmentEvaluationAction(formData: FormData) {
  try {
    const result = await recordAssessmentEvaluation(formData);
    const attemptId = String(formData.get("attemptId") ?? "");
    const applicationId = String(formData.get("applicationId") ?? "");
    if (attemptId) revalidatePath(`/admissions/assessments/attempts/${attemptId}`);
    if (applicationId) revalidatePath(`/admissions/applications/${applicationId}`);
    revalidatePath("/admissions/assessments");
    const saved =
      result.evaluationStatus === "FINAL"
        ? `Official result saved${result.result ? `: ${result.result}` : ""}.`
        : "Evaluation draft saved.";
    return { ok: true as const, message: saved, result };
  } catch (error) {
    return failure(error, "recordAssessmentEvaluation");
  }
}

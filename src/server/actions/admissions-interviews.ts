"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  createInterviewCriterion,
  createInterviewRound,
  setInterviewCriterionStatus,
  setInterviewRoundStatus,
  updateInterviewRound,
} from "@/server/services/admissions/interview-config";
import {
  saveInterviewEvaluationDraft,
  submitInterviewEvaluation,
} from "@/server/services/admissions/interview-evaluations";
import {
  cancelInterview,
  finalizeInterview,
  markInterviewNoShow,
  rescheduleInterview,
  scheduleInterview,
  startInterview,
} from "@/server/services/admissions/interviews";

export type AdmissionsInterviewActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  paths: string[] = [],
): Promise<AdmissionsInterviewActionResult> {
  try {
    const result = await work();
    revalidatePath("/admissions/settings");
    for (const path of paths) revalidatePath(path);
    const id =
      result && typeof result === "object" && "id" in result && typeof result.id === "string"
        ? result.id
        : undefined;
    return { ok: true, message: label, id };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions interview action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

function appPath(formData: FormData) {
  const applicationId = String(formData.get("applicationId") ?? "");
  return applicationId ? [`/admissions/applications/${applicationId}`] : [];
}

function interviewPaths(formData: FormData) {
  const paths = ["/admissions/interviews", ...appPath(formData)];
  const interviewId = String(formData.get("id") ?? formData.get("interviewId") ?? "");
  if (interviewId) paths.push(`/admissions/interviews/${interviewId}`);
  return paths;
}

export async function createInterviewRoundAction(formData: FormData) {
  return run("Interview round created.", () =>
    createInterviewRound(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateInterviewRoundAction(formData: FormData) {
  return run("Interview round updated.", () =>
    updateInterviewRound(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setInterviewRoundStatusAction(formData: FormData) {
  const status = String(formData.get("status") ?? "");
  return run(
    status === "INACTIVE" ? "Interview round deactivated." : "Interview round activated.",
    () =>
      setInterviewRoundStatus(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function createInterviewCriterionAction(formData: FormData) {
  return run("Interview criterion created.", () =>
    createInterviewCriterion(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setInterviewCriterionStatusAction(formData: FormData) {
  const status = String(formData.get("status") ?? "");
  return run(
    status === "INACTIVE" ? "Criterion deactivated." : "Criterion activated.",
    () =>
      setInterviewCriterionStatus(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
  );
}

export async function scheduleInterviewAction(formData: FormData) {
  return run(
    "Interview scheduled.",
    () => scheduleInterview(formObject(formData), String(formData.get("institutionId") ?? "")),
    interviewPaths(formData),
  );
}

export async function rescheduleInterviewAction(formData: FormData) {
  return run(
    "Interview rescheduled.",
    () => rescheduleInterview(formObject(formData), String(formData.get("institutionId") ?? "")),
    interviewPaths(formData),
  );
}

export async function cancelInterviewAction(formData: FormData) {
  return run(
    "Interview cancelled.",
    () => cancelInterview(formObject(formData), String(formData.get("institutionId") ?? "")),
    interviewPaths(formData),
  );
}

export async function markInterviewNoShowAction(formData: FormData) {
  return run(
    "Interview marked as no-show.",
    () => markInterviewNoShow(formObject(formData), String(formData.get("institutionId") ?? "")),
    interviewPaths(formData),
  );
}

export async function startInterviewAction(formData: FormData) {
  return run(
    "Interview started.",
    () => startInterview(formObject(formData), String(formData.get("institutionId") ?? "")),
    interviewPaths(formData),
  );
}

export async function finalizeInterviewAction(formData: FormData) {
  return run(
    "Interview finalized.",
    () => finalizeInterview(formObject(formData), String(formData.get("institutionId") ?? "")),
    interviewPaths(formData),
  );
}

export async function saveInterviewEvaluationDraftAction(formData: FormData) {
  return run(
    "Evaluation draft saved.",
    () =>
      saveInterviewEvaluationDraft(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    interviewPaths(formData),
  );
}

export async function submitInterviewEvaluationAction(formData: FormData) {
  return run(
    "Evaluation submitted.",
    () =>
      submitInterviewEvaluation(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    interviewPaths(formData),
  );
}

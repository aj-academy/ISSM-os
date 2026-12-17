"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError, type AppErrorCode } from "@/lib/errors/app-error";
import {
  saveFacultyInterviewDraft,
  submitFacultyInterviewEvaluation,
} from "@/server/services/admissions/faculty-interview-portal";

type Failure = {
  ok: false;
  message: string;
  code: AppErrorCode;
};

function failure(error: unknown): Failure {
  const safe = toSafeClientError(error);
  return { ok: false, message: safe.message, code: safe.code };
}

export async function saveFacultyInterviewDraftAction(input: {
  interviewId: string;
  recommendation?: "RECOMMEND" | "HOLD" | "NOT_RECOMMEND" | null;
  remarks?: string | null;
  scores: Array<{ criterionId: string; score: number; remarks?: string | null }>;
}) {
  try {
    const res = await saveFacultyInterviewDraft(input);
    return { ok: true as const, ...res };
  } catch (error) {
    return failure(error);
  }
}

export async function submitFacultyInterviewEvaluationAction(input: {
  interviewId: string;
  applicationId?: string;
  recommendation: "RECOMMEND" | "HOLD" | "NOT_RECOMMEND";
  remarks?: string | null;
  scores: Array<{ criterionId: string; score: number; remarks?: string | null }>;
}) {
  try {
    const res = await submitFacultyInterviewEvaluation(input);
    revalidatePath(`/faculty/interviews/${input.interviewId}`);
    revalidatePath("/faculty/interviews");
    revalidatePath(`/admissions/interviews/${input.interviewId}`);
    if (input.applicationId) {
      revalidatePath(`/admissions/applications/${input.applicationId}`);
    }
    return { ok: true as const, message: "Interview evaluation submitted.", result: res };
  } catch (error) {
    return failure(error);
  }
}

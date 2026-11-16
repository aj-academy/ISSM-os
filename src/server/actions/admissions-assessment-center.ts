"use server";

import { isAppError } from "@/lib/errors/app-error";
import type {
  AssessmentCenterAttemptRow,
  AssessmentCenterStats,
} from "@/lib/admissions/assessment-center";
import {
  hydrateAssessmentCenterApplications,
  listAssessmentCenterAttempts,
  probeAssessmentCodesReady,
} from "@/server/services/admissions/met-tests";

export type AssessmentCenterAttemptsActionResult =
  | {
      ok: true;
      attempts: AssessmentCenterAttemptRow[];
      stats: AssessmentCenterStats;
      testCounts: Record<string, { assigned: number; completed: number }>;
      maxMarksByTestId: Record<string, number | null>;
      applicationIds: string[];
    }
  | { ok: false; message: string };

export type AssessmentCenterApplicationsActionResult =
  | {
      ok: true;
      applications: Record<
        string,
        { application_number: string; applicant_name: string; programme_name: string }
      >;
    }
  | { ok: false; message: string };

export type AssessmentCodesReadyActionResult =
  | { ok: true; ready: boolean }
  | { ok: false; message: string };

/**
 * Deferred attempt snapshots + accurate Overview/Library KPIs.
 * Application name hydrate is a follow-up action so stats are not blocked.
 */
export async function loadAssessmentCenterAttemptsAction(): Promise<AssessmentCenterAttemptsActionResult> {
  try {
    const payload = await listAssessmentCenterAttempts();
    return {
      ok: true,
      attempts: payload.attempts,
      stats: payload.stats,
      testCounts: payload.testCounts,
      maxMarksByTestId: payload.maxMarksByTestId,
      applicationIds: payload.applicationIds,
    };
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error) ? error.safeMessage : "Assessment attempts could not be loaded.",
    };
  }
}

/** Assigned/Results applicant labels — after KPI core is already painted accurately. */
export async function loadAssessmentCenterApplicationsAction(
  applicationIds: string[],
): Promise<AssessmentCenterApplicationsActionResult> {
  try {
    const applications = await hydrateAssessmentCenterApplications(applicationIds);
    return { ok: true, applications };
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error)
        ? error.safeMessage
        : "Assessment applicant details could not be loaded.",
    };
  }
}

/** Create-tab only: probe code allocator without blocking Overview/Library paint. */
export async function loadAssessmentCodesReadyAction(): Promise<AssessmentCodesReadyActionResult> {
  try {
    const ready = await probeAssessmentCodesReady();
    return { ok: true, ready };
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error) ? error.safeMessage : "Assessment code status could not be loaded.",
    };
  }
}

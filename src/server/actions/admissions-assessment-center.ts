"use server";

import { isAppError } from "@/lib/errors/app-error";
import type { AssessmentCenterAttemptRow } from "@/lib/admissions/assessment-center";
import {
  listAssessmentCenterAttempts,
  probeAssessmentCodesReady,
} from "@/server/services/admissions/met-tests";

export type AssessmentCenterAttemptsActionResult =
  | { ok: true; attempts: AssessmentCenterAttemptRow[] }
  | { ok: false; message: string };

export type AssessmentCodesReadyActionResult =
  | { ok: true; ready: boolean }
  | { ok: false; message: string };

/** Deferred Assigned/Results hydrate for Assessment Center soft-nav. */
export async function loadAssessmentCenterAttemptsAction(): Promise<AssessmentCenterAttemptsActionResult> {
  try {
    const attempts = await listAssessmentCenterAttempts();
    return { ok: true, attempts };
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error) ? error.safeMessage : "Assessment attempts could not be loaded.",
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

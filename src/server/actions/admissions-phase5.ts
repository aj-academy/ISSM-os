"use server";

import { revalidatePath } from "next/cache";
import { admissionsFormPayload } from "@/lib/admissions/form-payload";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  cancelAssessment,
  markAssessmentNoShow,
  recordAssessmentResult,
  rescheduleAssessment,
  scheduleAssessment,
} from "@/server/services/admissions/assessment-attempts";
import {
  createAssessmentDefinition,
  createProgramAssessment,
  setAssessmentDefinitionStatus,
  setProgramAssessmentStatus,
  updateAssessmentDefinition,
} from "@/server/services/admissions/assessments";
import {
  createEligibilityRule,
  setEligibilityRuleStatus,
  updateEligibilityRule,
} from "@/server/services/admissions/eligibility-rules";
import {
  finalizeEligibilityReview,
  reopenEligibilityReview,
  startEligibilityReview,
  updateEligibilityRuleResult,
} from "@/server/services/admissions/eligibility-reviews";

export type AdmissionsPhase5ActionResult =
  | { ok: true; message: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function formObject(formData: FormData) {
  return admissionsFormPayload(formData);
}

async function run(
  label: string,
  work: () => Promise<{ id?: string } | unknown>,
  paths: string[] = [],
): Promise<AdmissionsPhase5ActionResult> {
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
      logger.error("Admissions Phase 5 action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

function appPath(formData: FormData) {
  const applicationId = String(formData.get("applicationId") ?? "");
  return applicationId ? [`/admissions/applications/${applicationId}`] : [];
}

export async function createEligibilityRuleAction(formData: FormData) {
  return run("Eligibility rule created.", () =>
    createEligibilityRule(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateEligibilityRuleAction(formData: FormData) {
  return run("Eligibility rule updated.", () =>
    updateEligibilityRule(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setEligibilityRuleStatusAction(formData: FormData) {
  const status = String(formData.get("status") ?? "");
  return run(status === "INACTIVE" ? "Eligibility rule deactivated." : "Eligibility rule activated.", () =>
    setEligibilityRuleStatus(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function startEligibilityReviewAction(formData: FormData) {
  return run(
    "Eligibility review started.",
    () =>
      startEligibilityReview(
        String(formData.get("applicationId") ?? ""),
        String(formData.get("institutionId") ?? ""),
      ),
    appPath(formData),
  );
}

export async function updateEligibilityRuleResultAction(formData: FormData) {
  return run(
    "Eligibility rule result updated.",
    () =>
      updateEligibilityRuleResult(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    appPath(formData),
  );
}

export async function finalizeEligibilityReviewAction(formData: FormData) {
  return run(
    "Eligibility decision saved.",
    () =>
      finalizeEligibilityReview(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
    appPath(formData),
  );
}

export async function reopenEligibilityReviewAction(formData: FormData) {
  return run(
    "Eligibility review reopened.",
    () =>
      reopenEligibilityReview(
        String(formData.get("id") ?? ""),
        String(formData.get("institutionId") ?? ""),
      ),
    appPath(formData),
  );
}

export async function createAssessmentDefinitionAction(formData: FormData) {
  return run("Assessment created.", () =>
    createAssessmentDefinition(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateAssessmentDefinitionAction(formData: FormData) {
  return run("Assessment updated.", () =>
    updateAssessmentDefinition(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setAssessmentDefinitionStatusAction(formData: FormData) {
  const status = String(formData.get("status") ?? "");
  return run(status === "INACTIVE" ? "Assessment deactivated." : "Assessment activated.", () =>
    setAssessmentDefinitionStatus(
      formObject(formData),
      String(formData.get("institutionId") ?? ""),
    ),
  );
}

export async function createProgramAssessmentAction(formData: FormData) {
  return run("Programme assessment mapped.", () =>
    createProgramAssessment(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function setProgramAssessmentStatusAction(formData: FormData) {
  const status = String(formData.get("status") ?? "");
  return run(
    status === "INACTIVE" ? "Programme assessment deactivated." : "Programme assessment activated.",
    () =>
      setProgramAssessmentStatus(
        formObject(formData),
        String(formData.get("institutionId") ?? ""),
      ),
  );
}

export async function scheduleAssessmentAction(formData: FormData) {
  return run(
    "Assessment scheduled.",
    () => scheduleAssessment(formObject(formData), String(formData.get("institutionId") ?? "")),
    appPath(formData),
  );
}

export async function rescheduleAssessmentAction(formData: FormData) {
  return run(
    "Assessment rescheduled.",
    () => rescheduleAssessment(formObject(formData), String(formData.get("institutionId") ?? "")),
    appPath(formData),
  );
}

export async function cancelAssessmentAction(formData: FormData) {
  return run(
    "Assessment cancelled.",
    () => cancelAssessment(formObject(formData), String(formData.get("institutionId") ?? "")),
    appPath(formData),
  );
}

export async function markAssessmentNoShowAction(formData: FormData) {
  return run(
    "Attempt marked as no-show.",
    () => markAssessmentNoShow(formObject(formData), String(formData.get("institutionId") ?? "")),
    appPath(formData),
  );
}

export async function recordAssessmentResultAction(formData: FormData) {
  return run(
    "Assessment result recorded.",
    () =>
      recordAssessmentResult(formObject(formData), String(formData.get("institutionId") ?? "")),
    appPath(formData),
  );
}

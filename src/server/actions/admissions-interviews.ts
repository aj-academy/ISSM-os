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
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { queueStudentInterviewInvitation } from "@/server/services/admissions/communications/interview-invitation";
import { createManualJob } from "@/server/services/admissions/communications/jobs";
import { notifyInterviewParticipantsServer } from "@/server/services/admissions/faculty-interview-portal";
import { resolveDefaultTemplateId } from "@/server/services/admissions/communications/default-templates";
import type { AdmissionCommunicationChannel } from "@/types/admissions";

async function resolveInterviewInvitationTemplateId(
  institutionId: string,
  preferredTemplateId: string,
): Promise<string | null> {
  if (preferredTemplateId) return preferredTemplateId;
  // Exact default code first (installs defaults when missing); never matches on QA-named templates.
  const byCode = await resolveDefaultTemplateId(institutionId, "INTERVIEW_INVITATION_STUDENT");
  if (byCode) return byCode;
  // Legacy fallback for institutions with custom, uncoded interview templates.
  const service = createServiceRoleClient();
  const { data } = await service
    .from("admission_communication_templates")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("channel", "EMAIL")
    .eq("active", true)
    .is("code", null)
    .ilike("name", "%interview%")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

async function resolveInterviewPanelTemplateId(
  institutionId: string,
  fallbackTemplateId: string,
): Promise<string> {
  const panelTemplateId = await resolveDefaultTemplateId(
    institutionId,
    "INTERVIEW_ASSIGNMENT_PANEL",
  );
  return panelTemplateId ?? fallbackTemplateId;
}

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
    const rawId =
      result && typeof result === "object" && result !== null && "id" in result
        ? (result as { id: unknown }).id
        : undefined;
    const id =
      typeof rawId === "string" && rawId.trim()
        ? rawId.trim()
        : rawId != null && String(rawId).trim()
          ? String(rawId).trim()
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

/**
 * Schedule interview and optionally queue invitation via communications engine.
 * Does not use mailto. When templateId is absent, schedules only and reports
 * that communication setup is required.
 */
export async function scheduleInterviewAndSendAction(
  formData: FormData,
): Promise<AdmissionsInterviewActionResult> {
  try {
    const institutionId = String(formData.get("institutionId") ?? "");
    const applicationId = String(formData.get("applicationId") ?? "") || null;
    const interview = await scheduleInterview(formObject(formData), institutionId);
    for (const path of interviewPaths(formData)) revalidatePath(path);
    revalidatePath("/admissions/interviews");

    const preferredTemplateId = String(formData.get("templateId") ?? "").trim();
    const channel = String(formData.get("channel") ?? "EMAIL") as AdmissionCommunicationChannel;
    const templateId = await resolveInterviewInvitationTemplateId(
      institutionId,
      preferredTemplateId,
    );
    if (!templateId) {
      return {
        ok: true,
        message:
          "Interview scheduled. Configure an active EMAIL interview invitation template to queue Send.",
        id: interview.id,
      };
    }

    const queuedFor: string[] = [];
    try {
      if (interview.id) {
        const studentQueue = await queueStudentInterviewInvitation({
          interviewId: interview.id,
          templateId,
          channel,
          createWhenNone: true,
        });
        if (studentQueue === "queued" || studentQueue === "reuse-unsent") queuedFor.push("student");
      }
    } catch {
      return {
        ok: true,
        message:
          "Interview scheduled. Invitation could not be queued — check communication templates/channels and Lead Ops permission.",
        id: interview.id,
      };
    }

    // Panel / counsellor notifications use the panel-assignment template (student template as fallback).
    // Resolves authorized registered faculty & counsellor emails on the server (fixing the faculty email gap).
    const panelTemplateId = await resolveInterviewPanelTemplateId(institutionId, templateId);
    if (panelTemplateId && applicationId) {
      const serverNotified = await notifyInterviewParticipantsServer({
        interviewId: interview.id,
        applicationId,
        templateId: panelTemplateId,
        eventKind: "SCHEDULED",
        versionTag: String(formData.get("scheduledAt") ?? "v1"),
      });
      queuedFor.push(...serverNotified.queued);

      if (!serverNotified.queued.includes("counsellor")) {
        try {
          await createManualJob({
            templateId: panelTemplateId,
            channel: "EMAIL",
            recipientType: "ASSIGNED_COUNSELLOR",
            applicationId,
          });
          queuedFor.push("counsellor");
        } catch {
          // Counsellor invite only when a linked lead has an assigned counsellor.
        }
      }
    }

    return {
      ok: true,
      message: queuedFor.length
        ? `Interview scheduled and invitation queued (${queuedFor.join(", ")}).`
        : "Interview scheduled. No new invitation was queued.",
      id: interview.id,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Admissions interview schedule-and-send failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function rescheduleInterviewAction(formData: FormData) {
  const result = await run(
    "Interview rescheduled.",
    () => rescheduleInterview(formObject(formData), String(formData.get("institutionId") ?? "")),
    interviewPaths(formData),
  );
  if (!result.ok || !result.id) return result;
  try {
    const institutionId = String(formData.get("institutionId") ?? "");
    const templateId = await resolveInterviewInvitationTemplateId(institutionId, "");
    if (templateId) {
      const queued = await queueStudentInterviewInvitation({
        interviewId: result.id,
        templateId,
        channel: "EMAIL",
        createWhenNone: false,
      });
      const panelTemplateId = await resolveInterviewPanelTemplateId(institutionId, templateId);
      const applicationId = String(formData.get("applicationId") ?? "");
      const notified = applicationId
        ? await notifyInterviewParticipantsServer({
            interviewId: result.id,
            applicationId,
            templateId: panelTemplateId,
            eventKind: "RESCHEDULED",
            versionTag: String(formData.get("scheduledAt") ?? Date.now()),
          })
        : { queued: [] };
      if (queued === "queued" || notified.queued.length > 0) {
        return {
          ...result,
          message: "Interview rescheduled. Updated notifications were queued for student, faculty, and counsellor.",
        };
      }
    }
  } catch {
    // The saved schedule stands even when the invitation cannot be queued.
  }
  return result;
}

export async function cancelInterviewAction(formData: FormData) {
  const result = await run(
    "Interview cancelled.",
    () => cancelInterview(formObject(formData), String(formData.get("institutionId") ?? "")),
    interviewPaths(formData),
  );
  if (!result.ok || !result.id) return result;
  try {
    const institutionId = String(formData.get("institutionId") ?? "");
    const applicationId = String(formData.get("applicationId") ?? "");
    const templateId = await resolveInterviewInvitationTemplateId(institutionId, "");
    if (templateId && applicationId) {
      const panelTemplateId = await resolveInterviewPanelTemplateId(institutionId, templateId);
      await notifyInterviewParticipantsServer({
        interviewId: result.id,
        applicationId,
        templateId: panelTemplateId,
        eventKind: "CANCELLED",
        versionTag: `cancelled-${Date.now()}`,
      });
    }
  } catch {
    // Best-effort cancellation notification
  }
  return result;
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

/**
 * Single server round-trip: persist scores/draft, then submit.
 * Avoids relying on the draft action's returned id crossing the client boundary.
 */
export async function saveAndSubmitInterviewEvaluationAction(formData: FormData) {
  const institutionId = String(formData.get("institutionId") ?? "");
  return run(
    "Evaluation submitted.",
    async () => {
      const draft = await saveInterviewEvaluationDraft(formObject(formData), institutionId);
      return submitInterviewEvaluation(
        {
          evaluationId: draft.id,
          recommendation: formData.get("recommendation"),
          remarks: formData.get("remarks"),
        },
        institutionId,
      );
    },
    interviewPaths(formData),
  );
}

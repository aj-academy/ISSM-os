import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import {
  isApplicationDetailTabId,
  type ApplicationDetailTabId,
} from "@/lib/admissions/application-tab-ids";
import { deriveBusinessJourney } from "@/lib/admissions/business-journey";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { getApplicationConfirmationPanel } from "@/server/services/admissions/admission-confirmations";
import { getApplicationDocumentChecklist } from "@/server/services/admissions/application-documents";
import { getApplication } from "@/server/services/admissions/applications";
import { getApplicationAssessmentPanel } from "@/server/services/admissions/assessment-attempts";
import {
  listFormAttachmentsForApplication,
} from "@/server/services/admissions/application-forms";
import { getApplicationTimeline } from "@/server/services/admissions/application-timeline";
import { loadBusinessJourneySnapshots } from "@/server/services/admissions/business-journey-snapshots";
import { listStudentRecordCommunicationHistory } from "@/server/services/admissions/communications/student-record-email";
import { listCommunicationTemplates } from "@/server/services/admissions/communications/templates";
import { getApplicationCounsellorPanel } from "@/server/services/admissions/counsellor-discussions";
import { getEligibilityReview } from "@/server/services/admissions/eligibility-reviews";
import { getApplicationFeePanel } from "@/server/services/admissions/fee-discussions";
import { getExternalBookingAcknowledgement } from "@/server/services/admissions/counselling-workflow";
import {
  getApplicationInterviewPanel,
  listEligiblePanelMembers,
} from "@/server/services/admissions/interviews";
import {
  listMetAttemptsForApplication,
  listPublishedMetTestsForSend,
} from "@/server/services/admissions/met-runner";
import { getApplicationOfferPanel } from "@/server/services/admissions/offers";
import { getApplicationR1Decision } from "@/server/services/admissions/r1-progression";
import { getApplicationSelectionPanel } from "@/server/services/admissions/selection";
import { listApplicationStageEvents } from "@/server/services/admissions/stage-administration";
import { getApplicationHandoverPanel } from "@/server/services/admissions/student-handover";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

/** Slim journey for detail shell — statuses only, not full panel payloads. */
export async function loadApplicationDetailShellJourney(applicationId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const application = await getApplication(applicationId);
  const [snapshots, documentChecklist, r1Decision] = await Promise.all([
    loadBusinessJourneySnapshots({
      institutionId: ctx.session.user.institution_id,
      applications: [
        {
          id: application.id,
          status: application.status,
          offeringId: application.admission_program_offering_id,
        },
      ],
    }),
    getApplicationDocumentChecklist(applicationId),
    getApplicationR1Decision(applicationId).catch(() => null),
  ]);
  const snapshot = snapshots.get(application.id);
  const hasPublishedMetTests =
    snapshot?.assessmentState === "pending" && snapshot.assessmentDetail === "MET not attempted"
      ? true
      : snapshot?.assessmentState !== "not_required";
  const businessJourney = snapshot
    ? deriveBusinessJourney(snapshot)
    : deriveBusinessJourney({
        applicationStatus: application.status,
        documentsState: documentChecklist.completeness.state,
        eligibilityStatus: null,
        assessmentState: "pending",
        interviewState: "pending",
        counsellorDiscussionStatus: null,
        selectionDecision: null,
        feeDiscussionStatus: null,
        offerStatus: null,
        confirmationStatus: null,
        handoverStatus: null,
      });

  return {
    application,
    documentChecklist,
    r1Decision: r1Decision
      ? { decision: r1Decision.decision, reason: r1Decision.reason }
      : null,
    businessJourney,
    hasPublishedMetTests,
  };
}

export async function loadApplicationDetailTab(
  applicationId: string,
  tabRaw: string,
): Promise<{ tab: ApplicationDetailTabId; payload: Record<string, unknown> }> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (!isApplicationDetailTabId(tabRaw)) {
    throw new AppError("VALIDATION_ERROR", "Unknown application tab.");
  }
  const tab = tabRaw;

  switch (tab) {
    case "overview": {
      const [eligibilityDetail, assessmentPanel, metAttempts, stageEvents] = await Promise.all([
        getEligibilityReview(applicationId),
        getApplicationAssessmentPanel(applicationId),
        ctx.canManageApplications
          ? listMetAttemptsForApplication(applicationId)
          : Promise.resolve([]),
        listApplicationStageEvents(applicationId),
      ]);
      return {
        tab,
        payload: {
          eligibilityDetail,
          assessmentPanel,
          metAttempts,
          stageEvents,
        },
      };
    }
    case "documents": {
      const [documentChecklist, formAttachments] = await Promise.all([
        getApplicationDocumentChecklist(applicationId),
        listFormAttachmentsForApplication(applicationId),
      ]);
      return {
        tab,
        payload: {
          documentChecklist: documentChecklist.items,
          documentCompleteness: documentChecklist.completeness,
          formAttachments,
        },
      };
    }
    case "eligibility": {
      const eligibilityDetail = await getEligibilityReview(applicationId);
      return { tab, payload: { eligibilityDetail } };
    }
    case "assessment": {
      const [assessmentPanel, metAttempts, metPublishedTests, templates] = await Promise.all([
        getApplicationAssessmentPanel(applicationId),
        ctx.canManageApplications
          ? listMetAttemptsForApplication(applicationId)
          : Promise.resolve([]),
        ctx.canManageApplications
          ? listPublishedMetTestsForSend()
          : Promise.resolve([]),
        ctx.canManageLeadOps
          ? listCommunicationTemplates({ channel: "EMAIL", activeOnly: true })
          : Promise.resolve([]),
      ]);
      return {
        tab,
        payload: {
          assessmentPanel,
          metAttempts,
          metPublishedTests,
          metEmailTemplates: templates.map((row) => ({ id: row.id, name: row.name })),
        },
      };
    }
    case "interview": {
      const [interviewPanel, eligiblePanelMembers, templates] = await Promise.all([
        getApplicationInterviewPanel(applicationId),
        ctx.canScheduleInterviews
          ? listEligiblePanelMembers()
          : Promise.resolve([]),
        ctx.canManageLeadOps
          ? listCommunicationTemplates({ channel: "EMAIL", activeOnly: true })
          : Promise.resolve([]),
      ]);
      const interviewInvitationTemplates = templates
        .filter(
          (template) =>
            /interview/i.test(template.name) &&
            template.code !== "INTERVIEW_ASSIGNMENT_PANEL" &&
            template.code !== "INTERVIEW_REMINDER",
        )
        .map((template) => ({
          id: template.id,
          name: template.name,
          channel: template.channel,
        }));
      return {
        tab,
        payload: {
          interviewPanel,
          eligiblePanelMembers,
          interviewInvitationTemplates,
        },
      };
    }
    case "counselling": {
      const [counsellorPanel, offerPanel, externalBookingAck] = await Promise.all([
        getApplicationCounsellorPanel(applicationId),
        getApplicationOfferPanel(applicationId).catch(() => null),
        getExternalBookingAcknowledgement(applicationId).catch(() => null),
      ]);
      return { tab, payload: { counsellorPanel, offerPanel, externalBookingAck } };
    }
    case "selection": {
      const selectionPanel = await getApplicationSelectionPanel(applicationId);
      return { tab, payload: { selectionPanel } };
    }
    case "fees": {
      const [feePanel, externalBookingAck] = await Promise.all([
        getApplicationFeePanel(applicationId),
        getExternalBookingAcknowledgement(applicationId).catch(() => null),
      ]);
      return { tab, payload: { feePanel, externalBookingAck } };
    }
    case "offer": {
      const offerPanel = await getApplicationOfferPanel(applicationId);
      return { tab, payload: { offerPanel } };
    }
    case "confirmation": {
      const confirmationPanel = await getApplicationConfirmationPanel(applicationId);
      return { tab, payload: { confirmationPanel } };
    }
    case "handover": {
      const handoverPanel = await getApplicationHandoverPanel(applicationId);
      return { tab, payload: { handoverPanel } };
    }
    case "communications": {
      const communicationJobs = ctx.studentCommunication.canViewStudentCommunicationHistory
        ? await listStudentRecordCommunicationHistory({ applicationId, limit: 20 }).catch(
            () => [],
          )
        : [];
      return { tab, payload: { communicationJobs } };
    }
    case "history": {
      const timelineItems = await getApplicationTimeline(applicationId);
      return { tab, payload: { timelineItems } };
    }
    default: {
      const _exhaustive: never = tab;
      void _exhaustive;
      throw new AppError("VALIDATION_ERROR", "Unknown application tab.");
    }
  }
}

import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { notFound } from "next/navigation";
import { AdmissionsApplicationDetail } from "@/components/admissions/application-detail";
import { AdmissionsRoutePending } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { ADMISSIONS_STAFF_ROLE_LABELS, type AdmissionCommunicationJob } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { isDocumentRecoveryEnabled } from "@/server/services/data-protection/document-recovery-gate";
import { getApplicationAssessmentPanel } from "@/server/services/admissions/assessment-attempts";
import { getApplicationDocumentChecklist } from "@/server/services/admissions/application-documents";
import {
  getApplication,
  getOperationalCampus,
  listOpenOfferingsForApplications,
} from "@/server/services/admissions/applications";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import { listOfferingUniversities } from "@/server/services/admissions/awarding-universities";
import { getEligibilityReview } from "@/server/services/admissions/eligibility-reviews";
import {
  getApplicationInterviewPanel,
  listEligiblePanelMembers,
} from "@/server/services/admissions/interviews";
import { getApplicationConfirmationPanel } from "@/server/services/admissions/admission-confirmations";
import { getApplicationHandoverPanel } from "@/server/services/admissions/student-handover";
import { getApplicationCounsellorPanel } from "@/server/services/admissions/counsellor-discussions";
import { getApplicationFeePanel } from "@/server/services/admissions/fee-discussions";
import { getApplicationOfferPanel } from "@/server/services/admissions/offers";
import { getApplicationSelectionPanel } from "@/server/services/admissions/selection";
import { listCommunicationTemplates } from "@/server/services/admissions/communications/templates";
import { listStudentRecordCommunicationHistory } from "@/server/services/admissions/communications/student-record-email";
import {
  listFormAttachmentsForApplication,
  type AdmissionFormAttachment,
} from "@/server/services/admissions/application-forms";
import { listIntakeReceiptsForLead } from "@/server/services/admissions/crm-events";
import {
  listMetAttemptsForApplication,
  listPublishedMetTestsForSend,
} from "@/server/services/admissions/met-runner";
import type { MetAttemptStaffRow, MetPublishedTestOption } from "@/lib/admissions/met-runner";
import type { ApplicationTimelineItem } from "@/lib/admissions/application-timeline";
import { getApplicationTimeline } from "@/server/services/admissions/application-timeline";
import { getLeadByConvertedApplicationId } from "@/server/services/admissions/leads";
import { buildSourceAttributionView } from "@/lib/admissions/source-attribution";
import { canManageAdmissionStages, canWaiveAdmissionR1 } from "@/lib/admissions/access";
import { getApplicationR1Decision } from "@/server/services/admissions/r1-progression";
import { listApplicationStageEvents } from "@/server/services/admissions/stage-administration";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type { StageExceptionEvent } from "@/lib/admissions/stage-administration";

export const dynamic = "force-dynamic";

async function AdmissionsApplicationDetailStream({
  params,
}: {
  params: Promise<{ applicationId: string }>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const { applicationId } = await params;
  const configured = isPublicSupabaseConfigured();

  if (!configured) {
    notFound();
  }

  let application: Awaited<ReturnType<typeof getApplication>> | null = null;
  let openOfferings: Awaited<ReturnType<typeof listOpenOfferingsForApplications>> = [];
  let documentChecklist: Awaited<ReturnType<typeof getApplicationDocumentChecklist>> = {
    items: [],
    completeness: {
      requiredTotal: 0,
      requiredVerified: 0,
      requiredMissing: 0,
      requiredRejected: 0,
      requiredUnderReview: 0,
      state: "COMPLETE",
      summary: "No documents required",
    },
  };
  let eligibilityDetail: Awaited<ReturnType<typeof getEligibilityReview>> = {
    review: null,
    rules: [],
    results: [],
    events: [],
    documentCompleteness: documentChecklist.completeness,
  };
  let assessmentPanel: Awaited<ReturnType<typeof getApplicationAssessmentPanel>> = {
    mappings: [],
    attempts: [],
    eligibilityStatus: null,
    canSchedule: false,
  };
  let interviewPanel: Awaited<ReturnType<typeof getApplicationInterviewPanel>> = {
    rounds: [],
    interviews: [],
    eligibilityStatus: null,
    assessmentReady: false,
    canSchedule: false,
  };
  let counsellorPanel: Awaited<ReturnType<typeof getApplicationCounsellorPanel>> = {
    discussion: null,
  };
  let feePanel: Awaited<ReturnType<typeof getApplicationFeePanel>> = {
    discussion: null,
  };
  let selectionPanel: Awaited<ReturnType<typeof getApplicationSelectionPanel>> = {
    readiness: {
      applicationReady: false,
      documentsReady: false,
      eligibilityReady: false,
      assessmentReady: false,
      interviewReady: false,
      ready: false,
      applicationStatus: null,
      documentsSummary: "",
      eligibilityStatus: null,
      eligibilityCondition: null,
      assessmentSummary: "",
      interviewSummary: "",
      interviewRecommendation: null,
      blockers: [],
    },
    decision: null,
    events: [],
    interviewRecommendation: null,
  };
  let offerPanel: Awaited<ReturnType<typeof getApplicationOfferPanel>> = {
    offers: [],
    confirmation: {
      selectionSelected: false,
      hasActiveOrAcceptedOffer: false,
      offerAccepted: false,
      ready: false,
      summary: "",
      offerId: null,
      offerNumber: null,
    },
    selectionDecision: null,
  };
  let confirmationPanel: Awaited<ReturnType<typeof getApplicationConfirmationPanel>> = {
    readiness: {
      applicationReady: false,
      documentsReady: false,
      eligibilityReady: false,
      assessmentReady: false,
      interviewReady: false,
      selectionReady: false,
      offerReady: false,
      capacityReady: false,
      ready: false,
      applicationStatus: null,
      documentsSummary: "",
      eligibilityStatus: null,
      eligibilityCondition: null,
      assessmentSummary: "",
      interviewSummary: "",
      selectionDecision: null,
      offerStatus: null,
      offerId: null,
      offerNumber: null,
      seatCapacity: null,
      confirmedSeats: 0,
      remainingSeats: null,
      blockers: [],
    },
    confirmation: null,
    events: [],
    canConfirm: false,
  };
  let handoverPanel: Awaited<ReturnType<typeof getApplicationHandoverPanel>> = {
    readiness: {
      confirmationConfirmed: false,
      confirmationId: null,
      admissionNumber: null,
      applicantId: null,
      applicantEmail: null,
      applicantMobile: null,
      linkedUserId: null,
      programmeOfferingId: null,
      programmeId: null,
      institutionId: null,
      existingStudentLikely: false,
      ready: false,
      summary: "",
      identityNotes: [],
      blockers: [],
      identity: null,
      mappingPresent: false,
      mappingId: null,
      handover: null,
      handoverStatus: null,
      registerNumberPreview: null,
      canExecute: false,
      reconciliation: null,
    },
    handover: null,
    events: [],
    canExecute: false,
  };
  let eligiblePanelMembers: Awaited<ReturnType<typeof listEligiblePanelMembers>> = [];
  let communicationJobs: AdmissionCommunicationJob[] = [];
  let interviewInvitationTemplates: Array<{ id: string; name: string; channel: string }> = [];
  let sourceAttribution = buildSourceAttributionView({ lead: null });
  let offeringUniversities: Array<{ id: string; name: string; code: string }> = [];

  // Application shell must resolve first (404), then parallelize campus + lead
  // attribution with the lifecycle panel fan-out (was 3 sequential awaits before).
  try {
    application = await getApplication(applicationId);
  } catch (error) {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "VALIDATION_ERROR")) {
      notFound();
    }
    throw error;
  }

  const loadSourceAttribution = async () => {
    try {
      const linkedLead = await getLeadByConvertedApplicationId(applicationId);
      if (!linkedLead) return buildSourceAttributionView({ lead: null });
      const intakeReceipts = await listIntakeReceiptsForLead(linkedLead.id);
      return buildSourceAttributionView({ lead: linkedLead, intakeReceipts });
    } catch {
      return buildSourceAttributionView({ lead: null });
    }
  };

  const [campusResult, attributionResult, settled] = await Promise.all([
    getOperationalCampus().catch(() => null),
    loadSourceAttribution(),
    Promise.allSettled([
      listOpenOfferingsForApplications(),
      getApplicationDocumentChecklist(applicationId),
      getEligibilityReview(applicationId),
      getApplicationAssessmentPanel(applicationId),
      getApplicationInterviewPanel(applicationId),
      getApplicationCounsellorPanel(applicationId),
      getApplicationSelectionPanel(applicationId),
      getApplicationFeePanel(applicationId),
      getApplicationOfferPanel(applicationId),
      getApplicationConfirmationPanel(applicationId),
      getApplicationHandoverPanel(applicationId),
      ctx.canScheduleInterviews
        ? listEligiblePanelMembers()
        : Promise.resolve([] as Awaited<ReturnType<typeof listEligiblePanelMembers>>),
      ctx.studentCommunication.canViewStudentCommunicationHistory
        ? listStudentRecordCommunicationHistory({ applicationId, limit: 20 }).catch(
            () => [] as AdmissionCommunicationJob[],
          )
        : Promise.resolve([] as AdmissionCommunicationJob[]),
      ctx.canManageLeadOps
        ? listCommunicationTemplates({ channel: "EMAIL", activeOnly: true })
        : Promise.resolve([] as Awaited<ReturnType<typeof listCommunicationTemplates>>),
      ctx.canManageApplications
        ? listMetAttemptsForApplication(applicationId)
        : Promise.resolve([] as MetAttemptStaffRow[]),
      ctx.canManageApplications
        ? listPublishedMetTestsForSend()
        : Promise.resolve([] as MetPublishedTestOption[]),
      listFormAttachmentsForApplication(applicationId),
      getApplicationTimeline(applicationId),
      getApplicationR1Decision(applicationId),
      listApplicationStageEvents(applicationId),
    ]),
  ]);

  const campusLabel = campusResult?.name ?? "";
  sourceAttribution = attributionResult;

  const take = <T,>(index: number, fallback: T): T => {
    const result = settled[index];
    if (result.status === "fulfilled") return result.value as T;
    if (
      isAppError(result.reason) &&
      (result.reason.code === "NOT_FOUND" || result.reason.code === "VALIDATION_ERROR")
    ) {
      return fallback;
    }
    return fallback;
  };

  openOfferings = take(0, openOfferings);
  documentChecklist = take(1, documentChecklist);
  eligibilityDetail = take(2, eligibilityDetail);
  assessmentPanel = take(3, assessmentPanel);
  interviewPanel = take(4, interviewPanel);
  counsellorPanel = take(5, counsellorPanel);
  selectionPanel = take(6, selectionPanel);
  feePanel = take(7, feePanel);
  offerPanel = take(8, offerPanel);
  confirmationPanel = take(9, confirmationPanel);
  handoverPanel = take(10, handoverPanel);
  eligiblePanelMembers = take(11, eligiblePanelMembers);
  communicationJobs = take(12, communicationJobs);
  const activeEmailTemplates = take(
    13,
    [] as Awaited<ReturnType<typeof listCommunicationTemplates>>,
  );
  interviewInvitationTemplates = activeEmailTemplates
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
  const metEmailTemplates = activeEmailTemplates.map((template) => ({
    id: template.id,
    name: template.name,
  }));
  const metAttempts = take(14, [] as MetAttemptStaffRow[]);
  const metPublishedTests = take(15, [] as MetPublishedTestOption[]);
  const formAttachments = take(16, [] as AdmissionFormAttachment[]);
  const timelineItems = take(17, [] as ApplicationTimelineItem[]);
  const r1Decision = take(18, null as Awaited<ReturnType<typeof getApplicationR1Decision>>);
  const stageEvents = take(19, [] as StageExceptionEvent[]);

  try {
    const mapped = await listOfferingUniversities(
      application.admission_program_offering_id,
      { status: "ACTIVE" },
    );
    offeringUniversities = mapped.map((row) => ({
      id: row.awarding_university_id,
      name: row.university_name ?? "University",
      code: row.university_code ?? "",
    }));
  } catch {
    offeringUniversities = [];
  }

  const institutionTimeZone = await getInstitutionTimezone(ctx.session.user.institution_id).catch(
    () => null,
  );

  let ownerStaffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];
  let currentOwnerName: string | null = null;
  if (ctx.canAssignLeads) {
    try {
      ownerStaffOptions = await listAssignableLeadStaff();
      const owner = ownerStaffOptions.find(
        (row) => row.id === (application.assigned_to_user_id ?? ""),
      );
      currentOwnerName = owner?.full_name ?? null;
    } catch {
      ownerStaffOptions = [];
    }
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <AdmissionsApplicationDetail
      application={application}
      openOfferings={openOfferings}
      institutionId={ctx.session.user.institution_id}
      campusLabel={campusLabel}
      canManageApplications={ctx.canManageApplications}
      canUploadDocuments={ctx.canUploadDocuments}
      canVerifyDocuments={ctx.canVerifyDocuments}
      canRequestDocuments={ctx.canManageLeadOps}
      formAttachments={formAttachments}
      canReviewEligibility={ctx.canReviewEligibility}
      canScheduleAssessments={ctx.canScheduleAssessments}
      canEvaluateAssessments={ctx.canEvaluateAssessments}
      canScheduleInterviews={ctx.canScheduleInterviews}
      canManageInterviews={ctx.canManageInterviews}
      canManageSelection={ctx.canManageSelection}
      canManageOffers={ctx.canManageOffers}
      canManageConfirmations={ctx.canManageConfirmations}
      documentChecklist={documentChecklist.items}
      documentCompleteness={documentChecklist.completeness}
      eligibilityDetail={eligibilityDetail}
      assessmentPanel={assessmentPanel}
      interviewPanel={interviewPanel}
      counsellorPanel={counsellorPanel}
      selectionPanel={selectionPanel}
      feePanel={feePanel}
      offerPanel={offerPanel}
      confirmationPanel={confirmationPanel}
      handoverPanel={handoverPanel}
      eligiblePanelMembers={eligiblePanelMembers}
      institutionTimeZone={institutionTimeZone}
      interviewInvitationTemplates={interviewInvitationTemplates}
      communicationJobs={communicationJobs}
      canRetryCommunications={ctx.canManageLeadOps}
      canSendStudentRecordEmail={ctx.studentCommunication.canSendStudentRecordEmail}
      canScheduleStudentRecordEmail={ctx.studentCommunication.canScheduleStudentRecordEmail}
      canWriteCustomEmailContent={ctx.studentCommunication.canWriteCustomEmailContent}
      metAttempts={metAttempts}
      metPublishedTests={metPublishedTests}
      metEmailTemplates={metEmailTemplates}
      r1Decision={
        r1Decision
          ? { decision: r1Decision.decision, reason: r1Decision.reason }
          : null
      }
      canWaiveR1={canWaiveAdmissionR1({
        canManageTeam: ctx.canManageTeam,
        admissionsRole: ctx.admissionsRole,
      })}
      canManageStages={canManageAdmissionStages({
        canManageTeam: ctx.canManageTeam,
        admissionsRole: ctx.admissionsRole,
      })}
      stageEvents={stageEvents}
      sourceAttribution={sourceAttribution}
      timelineItems={timelineItems}
      roleLabel={roleLabel}
      offeringUniversities={offeringUniversities}
      canChangeAwardingUniversity={ctx.canManageSetup}
      documentRecoveryEnabled={isDocumentRecoveryEnabled()}
      canAssignOwner={ctx.canAssignLeads}
      ownerStaffOptions={ownerStaffOptions.map((row) => ({
        id: row.id,
        full_name: row.full_name,
        email: row.email,
        role_code: row.role_code,
      }))}
      currentOwnerName={currentOwnerName}
    />
  );
}

export default async function AdmissionsApplicationDetailPage({
  params,
}: {
  params: Promise<{ applicationId: string }>;
}) {
  return (
    <>
      <ShellPageChrome
        pageTitle="Application"
        breadcrumbs={[
          { label: "Applications", href: "/admissions/applications" },
          { label: "Detail" },
        ]}
      />
      <Suspense fallback={<AdmissionsRoutePending label="Opening application…" />}>
        <AdmissionsApplicationDetailStream params={params} />
      </Suspense>
    </>
  );
}

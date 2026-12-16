"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsApplicationProgress,
  AdmissionsBackButton,
  AdmissionsField,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatusBadge,
  AdmissionsTabs,
  AdmissionsTimeline,
  admissionsControlClassName,
  toneForApplicationStatus,
} from "@/components/admissions/ui";
import { IssmLoader } from "@/components/ux/issm-loader";
import { fetchApplicationTabClient } from "@/lib/admissions/application-tab-client";
import {
  detailTabFromJourneyTabId,
  type ApplicationDetailTabId,
} from "@/lib/admissions/application-tab-ids";
import { formatDisplayDate, formatDisplayDateTime } from "@/lib/datetime/display-format";
import { ApplicationDocumentsPanel } from "@/components/admissions/application-documents-panel";
import { ApplicationEligibilityPanel } from "@/components/admissions/application-eligibility-panel";
import { ApplicationAssessmentPanel } from "@/components/admissions/application-assessment-panel";
import { ApplicationAssessmentResultsSummary } from "@/components/admissions/application-assessment-results-summary";
import { ApplicationMetPanel } from "@/components/admissions/application-met-panel";
import { ApplicationR1ProgressionPanel } from "@/components/admissions/application-r1-progression-panel";
import { ApplicationStageAdministrationPanel } from "@/components/admissions/application-stage-administration-panel";
import {
  ApplicationDetailMoreMenu,
  type ApplicationDetailMoreAction,
} from "@/components/admissions/application-detail-more-menu";
import { ApplicationOwnerAssignDialog } from "@/components/admissions/application-owner-assign-dialog";
import {
  ApplicationWorkflowOverlay,
  workflowOverlayFromTabId,
  type ApplicationWorkflowOverlayKind,
} from "@/components/admissions/application-workflow-overlay";
import type { MetAttemptStaffRow, MetPublishedTestOption } from "@/lib/admissions/met-runner";
import { assessmentResultsFromApplication } from "@/lib/admissions/assessment-results-summary";
import { formatApplicationFeeAmount } from "@/lib/admissions/website-application-contract";
import { evaluateR1Progression, type R1DecisionValue } from "@/lib/admissions/r1-progression";
import {
  stageEvidenceFromPanels,
  type StageExceptionEvent,
} from "@/lib/admissions/stage-administration";
import type { ApplicationTimelineItem } from "@/lib/admissions/application-timeline";
import type { AdmissionFormAttachment } from "@/server/services/admissions/application-forms";
import { ApplicationInterviewPanel } from "@/components/admissions/application-interview-panel";
import { ApplicationCounsellorPanel } from "@/components/admissions/application-counsellor-panel";
import { ApplicationSelectionPanel } from "@/components/admissions/application-selection-panel";
import { ApplicationFeePanel } from "@/components/admissions/application-fee-panel";
import { ExternalBookingAcknowledgementCard } from "@/components/admissions/external-booking-acknowledgement-card";
import { UnifiedCounsellingOfferCard } from "@/components/admissions/unified-counselling-summary";
import type { ExternalBookingAcknowledgement } from "@/server/services/admissions/counselling-workflow";
import { ApplicationOfferPanel } from "@/components/admissions/application-offer-panel";
import { ApplicationAdmissionPanel } from "@/components/admissions/application-admission-panel";
import { ApplicationStudentHandoverPanel } from "@/components/admissions/application-student-handover-panel";
import { SourceAttributionPanel } from "@/components/admissions/source-attribution-panel";
import { CommunicationsHistorySection } from "@/components/admissions/automation/communications-history";
import { StudentEmailComposer, type StudentEmailComposerStage } from "@/components/admissions/student-email-composer";
import { ManualEmailComposer } from "@/components/email/manual-email-composer";

function StageContactActions({
  stage,
  label,
  canSend,
  mobile,
  whatsappHref,
  onEmail,
}: {
  stage: StudentEmailComposerStage;
  label: string;
  canSend: boolean;
  mobile: string | null | undefined;
  whatsappHref: string | null;
  onEmail: (stage: StudentEmailComposerStage) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`${label} contact`}>
      {canSend ? (
        <Button type="button" size="sm" variant="outline" onClick={() => onEmail(stage)}>
          Email
        </Button>
      ) : (
        <p className="m-0 text-xs text-[var(--issm-muted)]">Email is not enabled for your account.</p>
      )}
      {mobile ? (
        <Button asChild size="sm" variant="outline">
          <a href={`tel:${mobile}`}>Call</a>
        </Button>
      ) : null}
      {whatsappHref ? (
        <Button asChild size="sm" variant="outline">
          <a
            href={whatsappHref}
            target="_blank"
            rel="noreferrer"
            title="Opens WhatsApp. ISSM OS does not send this message."
          >
            WhatsApp
          </a>
        </Button>
      ) : null}
    </div>
  );
}
import {
  businessJourneySnapshotFromPanels,
  deriveBusinessJourney,
  type BusinessJourneyResult,
} from "@/lib/admissions/business-journey";
import { blockersFromStages } from "@/lib/admissions/application-next-action";
import type { SourceAttributionView } from "@/lib/admissions/source-attribution";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import {
  cancelApplicationAction,
  submitApplicationAction,
  updateDraftApplicationAction,
  type AdmissionsCrmActionResult,
} from "@/server/actions/admissions-applications";
import {
  setApplicationAwardingUniversityAction,
  type AdmissionsAwardingUniversityActionResult,
} from "@/server/actions/admissions-awarding-universities";
import { labelAdmissionStatus } from "@/lib/admissions/status-labels";
import {
  ADMISSION_APPLICATION_TRANSITIONS,
  admissionApplicantDisplayName,
  type AdmissionApplicationAssessmentPanel,
  type AdmissionApplicationConfirmationPanel,
  type AdmissionApplicationCounsellorPanel,
  type AdmissionApplicationDetail,
  type AdmissionApplicationFeePanel,
  type AdmissionApplicationHandoverPanel,
  type AdmissionApplicationInterviewPanel,
  type AdmissionApplicationOfferPanel,
  type AdmissionApplicationSelectionPanel,
  type AdmissionCommunicationJob,
  type AdmissionDocumentChecklistItem,
  type AdmissionDocumentCompleteness,
  type AdmissionEligibilityReviewDetail,
} from "@/types/admissions";

type EligiblePanelMember = {
  membershipId: string;
  userId: string;
  roleCode: string;
  fullName: string;
  email: string;
  department?: string | null;
  designation?: string | null;
  source?: "STAFF" | "FACULTY";
};

type OfferingOption = {
  id: string;
  label: string;
};

type UniversityOption = {
  id: string;
  name: string;
  code: string;
};

function formatDateTime(value: string | null, timeZone?: string | null) {
  return formatDisplayDateTime(value, { timeZone: timeZone ?? undefined });
}

function formatDateOnly(value: string | null, timeZone?: string | null) {
  return formatDisplayDate(value, { timeZone: timeZone ?? undefined });
}

const EMPTY_DOCUMENT_COMPLETENESS: AdmissionDocumentCompleteness = {
  requiredTotal: 0,
  requiredVerified: 0,
  requiredMissing: 0,
  requiredRejected: 0,
  requiredUnderReview: 0,
  state: "COMPLETE",
  summary: "No documents required",
};

const EMPTY_ELIGIBILITY: AdmissionEligibilityReviewDetail = {
  review: null,
  rules: [],
  results: [],
  events: [],
  documentCompleteness: EMPTY_DOCUMENT_COMPLETENESS,
};

const EMPTY_ASSESSMENT: AdmissionApplicationAssessmentPanel = {
  mappings: [],
  attempts: [],
  eligibilityStatus: null,
  canSchedule: false,
};

const EMPTY_INTERVIEW: AdmissionApplicationInterviewPanel = {
  rounds: [],
  interviews: [],
  eligibilityStatus: null,
  assessmentReady: false,
  canSchedule: false,
};

const EMPTY_COUNSELLOR: AdmissionApplicationCounsellorPanel = { discussion: null };
const EMPTY_FEE: AdmissionApplicationFeePanel = { discussion: null };

const EMPTY_SELECTION: AdmissionApplicationSelectionPanel = {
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

const EMPTY_OFFER: AdmissionApplicationOfferPanel = {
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

const EMPTY_CONFIRMATION: AdmissionApplicationConfirmationPanel = {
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

const EMPTY_HANDOVER: AdmissionApplicationHandoverPanel = {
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

function formatNamedCode(name: string | null | undefined, code: string | null | undefined) {
  const label = (name ?? "").trim();
  const short = (code ?? "").trim();
  if (!label) return "Not selected";
  if (!short || short.toLowerCase() === label.toLowerCase() || label.includes(`(${short})`)) {
    return label;
  }
  return `${label} (${short})`;
}

export function AdmissionsApplicationDetail({
  application,
  openOfferings,
  institutionId,
  campusLabel = "",
  canManageApplications,
  canUploadDocuments,
  canVerifyDocuments,
  canRequestDocuments = false,
  formAttachments: formAttachmentsProp = [],
  canReviewEligibility,
  canScheduleAssessments,
  canEvaluateAssessments,
  canScheduleInterviews,
  canManageInterviews,
  canManageSelection,
  canManageOffers,
  canManageConfirmations,
  documentChecklist: documentChecklistProp = [],
  documentCompleteness: documentCompletenessProp = EMPTY_DOCUMENT_COMPLETENESS,
  eligibilityDetail: eligibilityDetailProp = EMPTY_ELIGIBILITY,
  assessmentPanel: assessmentPanelProp = EMPTY_ASSESSMENT,
  interviewPanel: interviewPanelProp = EMPTY_INTERVIEW,
  counsellorPanel: counsellorPanelProp = EMPTY_COUNSELLOR,
  selectionPanel: selectionPanelProp = EMPTY_SELECTION,
  feePanel: feePanelProp = EMPTY_FEE,
  offerPanel: offerPanelProp = EMPTY_OFFER,
  confirmationPanel: confirmationPanelProp = EMPTY_CONFIRMATION,
  handoverPanel: handoverPanelProp = EMPTY_HANDOVER,
  eligiblePanelMembers: eligiblePanelMembersProp = [],
  institutionTimeZone = null,
  interviewInvitationTemplates: interviewInvitationTemplatesProp = [],
  communicationJobs: communicationJobsProp = [],
  canRetryCommunications = false,
  canSendStudentRecordEmail = false,
  canScheduleStudentRecordEmail = false,
  canWriteCustomEmailContent = false,
  metPublishedTests: metPublishedTestsProp = [],
  metAttempts: metAttemptsProp = [],
  metEmailTemplates: metEmailTemplatesProp = [],
  r1Decision = null,
  canWaiveR1 = false,
  canManageStages = false,
  stageEvents: stageEventsProp = [],
  sourceAttribution,
  canChangePrimarySource = false,
  leadSourceOptions = [],
  currentPrimarySourceId = "",
  timelineItems: timelineItemsProp = [],
  roleLabel,
  offeringUniversities = [],
  canChangeAwardingUniversity = false,
  documentRecoveryEnabled = false,
  canAssignOwner = false,
  ownerStaffOptions = [],
  currentOwnerName = null,
  deferTabPanels = false,
  initialBusinessJourney = null,
}: {
  application: AdmissionApplicationDetail;
  openOfferings: OfferingOption[];
  institutionId: string;
  /** Read-only operational campus. Not an awarding university and not a switcher. */
  campusLabel?: string;
  canManageApplications: boolean;
  offeringUniversities?: UniversityOption[];
  canChangeAwardingUniversity?: boolean;
  canUploadDocuments: boolean;
  canVerifyDocuments: boolean;
  canRequestDocuments?: boolean;
  formAttachments?: AdmissionFormAttachment[];
  /** Server-evaluated Phase 4 quarantine gate. Default off. */
  documentRecoveryEnabled?: boolean;
  canReviewEligibility: boolean;
  canScheduleAssessments: boolean;
  canEvaluateAssessments: boolean;
  canScheduleInterviews: boolean;
  canManageInterviews: boolean;
  canManageSelection: boolean;
  canManageOffers: boolean;
  canManageConfirmations: boolean;
  documentChecklist?: AdmissionDocumentChecklistItem[];
  documentCompleteness?: AdmissionDocumentCompleteness;
  eligibilityDetail?: AdmissionEligibilityReviewDetail;
  assessmentPanel?: AdmissionApplicationAssessmentPanel;
  interviewPanel?: AdmissionApplicationInterviewPanel;
  counsellorPanel?: AdmissionApplicationCounsellorPanel;
  selectionPanel?: AdmissionApplicationSelectionPanel;
  feePanel?: AdmissionApplicationFeePanel;
  offerPanel?: AdmissionApplicationOfferPanel;
  confirmationPanel?: AdmissionApplicationConfirmationPanel;
  handoverPanel?: AdmissionApplicationHandoverPanel;
  eligiblePanelMembers?: EligiblePanelMember[];
  institutionTimeZone?: string | null;
  interviewInvitationTemplates?: Array<{ id: string; name: string; channel: string }>;
  communicationJobs?: AdmissionCommunicationJob[];
  canRetryCommunications?: boolean;
  canSendStudentRecordEmail?: boolean;
  canScheduleStudentRecordEmail?: boolean;
  canWriteCustomEmailContent?: boolean;
  metPublishedTests?: MetPublishedTestOption[];
  metAttempts?: MetAttemptStaffRow[];
  metEmailTemplates?: Array<{ id: string; name: string }>;
  r1Decision?: {
    decision: R1DecisionValue;
    reason: string | null;
  } | null;
  canWaiveR1?: boolean;
  canManageStages?: boolean;
  stageEvents?: StageExceptionEvent[];
  sourceAttribution: SourceAttributionView;
  canChangePrimarySource?: boolean;
  leadSourceOptions?: AdmissionLeadSourceOption[];
  currentPrimarySourceId?: string;
  timelineItems?: ApplicationTimelineItem[];
  roleLabel: string;
  canAssignOwner?: boolean;
  ownerStaffOptions?: Array<{
    id: string;
    full_name: string;
    email: string;
    role_code: string;
  }>;
  currentOwnerName?: string | null;
  /** When true, lifecycle tab payloads load on demand via tab API. */
  deferTabPanels?: boolean;
  /** Slim journey from shell — used until full panels are available. */
  initialBusinessJourney?: BusinessJourneyResult | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [activeTab, setActiveTab] = useState<ApplicationDetailTabId>(() => {
    if (typeof window === "undefined") return "overview";
    return detailTabFromJourneyTabId(new URLSearchParams(window.location.search).get("tab"));
  });
  const [loadedTabs, setLoadedTabs] = useState<Set<ApplicationDetailTabId>>(
    () => new Set(deferTabPanels ? [] : [
      "overview",
      "documents",
      "eligibility",
      "assessment",
      "interview",
      "counselling",
      "selection",
      "fees",
      "offer",
      "confirmation",
      "handover",
      "communications",
      "history",
    ]),
  );
  const [tabLoading, setTabLoading] = useState<ApplicationDetailTabId | null>(null);
  const tabAbortRef = useRef<AbortController | null>(null);
  const loadedTabsRef = useRef(loadedTabs);
  useEffect(() => {
    loadedTabsRef.current = loadedTabs;
  }, [loadedTabs]);

  const [documentChecklist, setDocumentChecklist] = useState(documentChecklistProp);
  const [documentCompleteness, setDocumentCompleteness] = useState(documentCompletenessProp);
  const [formAttachments, setFormAttachments] = useState(formAttachmentsProp);
  const [eligibilityDetail, setEligibilityDetail] = useState(eligibilityDetailProp);
  const [assessmentPanel, setAssessmentPanel] = useState(assessmentPanelProp);
  const [interviewPanel, setInterviewPanel] = useState(interviewPanelProp);
  const [counsellorPanel, setCounsellorPanel] = useState(counsellorPanelProp);
  const [selectionPanel, setSelectionPanel] = useState(selectionPanelProp);
  const [feePanel, setFeePanel] = useState(feePanelProp);
  const [offerPanel, setOfferPanel] = useState(offerPanelProp);
  const [confirmationPanel, setConfirmationPanel] = useState(confirmationPanelProp);
  const [handoverPanel, setHandoverPanel] = useState(handoverPanelProp);
  const [eligiblePanelMembers, setEligiblePanelMembers] = useState(eligiblePanelMembersProp);
  const [interviewInvitationTemplates, setInterviewInvitationTemplates] = useState(
    interviewInvitationTemplatesProp,
  );
  const [communicationJobs, setCommunicationJobs] = useState(communicationJobsProp);
  const [metPublishedTests, setMetPublishedTests] = useState(metPublishedTestsProp);
  const [metAttempts, setMetAttempts] = useState(metAttemptsProp);
  const [metEmailTemplates, setMetEmailTemplates] = useState(metEmailTemplatesProp);
  const [stageEvents, setStageEvents] = useState(stageEventsProp);
  const [timelineItems, setTimelineItems] = useState(timelineItemsProp);
  const [externalBookingAck, setExternalBookingAck] = useState<ExternalBookingAcknowledgement | null>(null);
  const shellJourney = initialBusinessJourney;
  const [ownerDialogOpen, setOwnerDialogOpen] = useState(false);
  const [emailComposerOpen, setEmailComposerOpen] = useState(false);
  const [customEmailOpen, setCustomEmailOpen] = useState(false);
  const [emailComposerKey, setEmailComposerKey] = useState(0);
  const [emailStage, setEmailStage] = useState<StudentEmailComposerStage>("APPLICATION");
  const [workflowOverlay, setWorkflowOverlay] = useState<ApplicationWorkflowOverlayKind | null>(
    null,
  );
  const allowed = ADMISSION_APPLICATION_TRANSITIONS[application.status];
  const applicantName = admissionApplicantDisplayName({
    first_name: application.applicant_first_name,
    middle_name: application.applicant_middle_name,
    last_name: application.applicant_last_name,
  });
  const identityLabel = `${applicantName || "Applicant"} · ${application.application_number}`;
  const canOpenManageStage =
    canManageStages && application.status !== "DRAFT" && application.status !== "CANCELLED";

  const r1MetAttempts = metAttempts.map((attempt) => ({
    id: attempt.id,
    status: attempt.status,
    result: attempt.result,
    score: attempt.score,
    maxScore: attempt.max_score,
    percentage: attempt.percentage,
    submittedAt: attempt.submitted_at,
    passMark: attempt.pass_mark,
  }));
  const r1Evaluation = evaluateR1Progression({
    applicationStatus: application.status,
    documentsComplete: documentCompleteness.state === "COMPLETE",
    eligibilityStatus: eligibilityDetail.review?.status ?? null,
    requiredAssessmentIds: assessmentPanel.mappings
      .filter((mapping) => mapping.requirement_level === "REQUIRED" && mapping.status === "ACTIVE")
      .map((mapping) => mapping.id),
    legacyAttempts: assessmentPanel.attempts.map((attempt) => ({
      id: attempt.id,
      programAssessmentId: attempt.program_assessment_id,
      attemptNumber: attempt.attempt_number,
      attemptStatus: attempt.attempt_status,
      result: attempt.result,
      score: attempt.score,
      evaluatedAt: attempt.evaluated_at,
      passMarks: attempt.pass_marks,
    })),
    metAttempts: r1MetAttempts,
    decision: r1Decision?.decision ?? null,
  });
  function openStudentEmail(stage: StudentEmailComposerStage) {
    setWorkflowOverlay(null);
    setCustomEmailOpen(false);
    setEmailStage(stage);
    setEmailComposerKey((value) => value + 1);
    setEmailComposerOpen(true);
  }

  function closeWorkflowOverlay() {
    setWorkflowOverlay(null);
  }

  function openWorkflowOverlay(kind: ApplicationWorkflowOverlayKind) {
    setEmailComposerOpen(false);
    setCustomEmailOpen(false);
    setWorkflowOverlay(kind);
  }

  const mobileDigits = (application.applicant_mobile ?? "").replace(/\D/g, "");
  const whatsappHref = mobileDigits.length >= 8 ? `https://wa.me/${mobileDigits}` : null;

  const applyTabPayload = useCallback((tab: ApplicationDetailTabId, payload: Record<string, unknown>) => {
    if (tab === "overview") {
      if (payload.eligibilityDetail) {
        setEligibilityDetail(payload.eligibilityDetail as AdmissionEligibilityReviewDetail);
      }
      if (payload.assessmentPanel) {
        setAssessmentPanel(payload.assessmentPanel as AdmissionApplicationAssessmentPanel);
      }
      if (payload.metAttempts) setMetAttempts(payload.metAttempts as MetAttemptStaffRow[]);
      if (payload.stageEvents) setStageEvents(payload.stageEvents as StageExceptionEvent[]);
    }
    if (tab === "documents") {
      if (payload.documentChecklist) {
        setDocumentChecklist(payload.documentChecklist as AdmissionDocumentChecklistItem[]);
      }
      if (payload.documentCompleteness) {
        setDocumentCompleteness(payload.documentCompleteness as AdmissionDocumentCompleteness);
      }
      if (payload.formAttachments) {
        setFormAttachments(payload.formAttachments as AdmissionFormAttachment[]);
      }
    }
    if (tab === "eligibility" && payload.eligibilityDetail) {
      setEligibilityDetail(payload.eligibilityDetail as AdmissionEligibilityReviewDetail);
    }
    if (tab === "assessment") {
      if (payload.assessmentPanel) {
        setAssessmentPanel(payload.assessmentPanel as AdmissionApplicationAssessmentPanel);
      }
      if (payload.metAttempts) setMetAttempts(payload.metAttempts as MetAttemptStaffRow[]);
      if (payload.metPublishedTests) {
        setMetPublishedTests(payload.metPublishedTests as MetPublishedTestOption[]);
      }
      if (payload.metEmailTemplates) {
        setMetEmailTemplates(payload.metEmailTemplates as Array<{ id: string; name: string }>);
      }
    }
    if (tab === "interview") {
      if (payload.interviewPanel) {
        setInterviewPanel(payload.interviewPanel as AdmissionApplicationInterviewPanel);
      }
      if (payload.eligiblePanelMembers) {
        setEligiblePanelMembers(payload.eligiblePanelMembers as EligiblePanelMember[]);
      }
      if (payload.interviewInvitationTemplates) {
        setInterviewInvitationTemplates(
          payload.interviewInvitationTemplates as Array<{
            id: string;
            name: string;
            channel: string;
          }>,
        );
      }
    }
    if (tab === "counselling") {
      if (payload.counsellorPanel) {
        setCounsellorPanel(payload.counsellorPanel as AdmissionApplicationCounsellorPanel);
      }
      if (payload.offerPanel) {
        setOfferPanel(payload.offerPanel as AdmissionApplicationOfferPanel);
      }
      if (payload.externalBookingAck) {
        setExternalBookingAck(payload.externalBookingAck as ExternalBookingAcknowledgement);
      }
    }
    if (tab === "selection" && payload.selectionPanel) {
      setSelectionPanel(payload.selectionPanel as AdmissionApplicationSelectionPanel);
    }
    if (tab === "fees") {
      if (payload.feePanel) {
        setFeePanel(payload.feePanel as AdmissionApplicationFeePanel);
      }
      if (payload.externalBookingAck) {
        setExternalBookingAck(payload.externalBookingAck as ExternalBookingAcknowledgement);
      }
    }
    if (tab === "offer" && payload.offerPanel) {
      setOfferPanel(payload.offerPanel as AdmissionApplicationOfferPanel);
    }
    if (tab === "confirmation" && payload.confirmationPanel) {
      setConfirmationPanel(payload.confirmationPanel as AdmissionApplicationConfirmationPanel);
    }
    if (tab === "handover" && payload.handoverPanel) {
      setHandoverPanel(payload.handoverPanel as AdmissionApplicationHandoverPanel);
    }
    if (tab === "communications" && payload.communicationJobs) {
      setCommunicationJobs(payload.communicationJobs as AdmissionCommunicationJob[]);
    }
    if (tab === "history" && payload.timelineItems) {
      setTimelineItems(payload.timelineItems as ApplicationTimelineItem[]);
    }
  }, []);

  const loadTab = useCallback(
    async (tab: ApplicationDetailTabId, options?: { force?: boolean }) => {
      if (!deferTabPanels) return;
      if (!options?.force && loadedTabsRef.current.has(tab)) return;
      tabAbortRef.current?.abort();
      const abort = new AbortController();
      tabAbortRef.current = abort;
      setTabLoading(tab);
      const result = await fetchApplicationTabClient(application.id, tab, abort.signal);
      if (abort.signal.aborted) return;
      setTabLoading(null);
      if (!result.ok || !result.payload) return;
      applyTabPayload(tab, result.payload);
      setLoadedTabs((prev) => {
        const next = new Set(prev);
        next.add(tab);
        return next;
      });
    },
    [application.id, applyTabPayload, deferTabPanels],
  );

  const refreshActiveTab = useCallback(() => {
    if (deferTabPanels) {
      void loadTab(activeTab, { force: true });
      return;
    }
    router.refresh();
  }, [activeTab, deferTabPanels, loadTab, router]);

  useEffect(() => {
    if (!deferTabPanels) return;
    let active = true;
    // Defer so loadTab's loading setState is not synchronous inside the effect.
    queueMicrotask(() => {
      if (active) void loadTab(activeTab);
    });
    return () => {
      active = false;
    };
  }, [activeTab, deferTabPanels, loadTab]);

  const stageEvidence = stageEvidenceFromPanels({
    applicationStatus: application.status,
    r1Decided: r1Decision != null,
    rounds: interviewPanel.rounds,
    interviews: interviewPanel.interviews,
    counsellingStatus: counsellorPanel.discussion?.status ?? null,
    selectionDecision: selectionPanel.decision?.decision ?? null,
    feeStatus: feePanel.discussion?.status ?? null,
    offerStatus: offerPanel.offers.some((offer) => offer.status === "ACCEPTED")
      ? "ACCEPTED"
      : offerPanel.offers.some((offer) => offer.status === "ISSUED")
        ? "ISSUED"
        : (offerPanel.offers[0]?.status ?? null),
    confirmationStatus: confirmationPanel.confirmation?.status ?? null,
    handoverStatus: handoverPanel.handover?.status ?? null,
    events: stageEvents,
  });

  const panelsReadyForJourney =
    !deferTabPanels ||
    loadedTabs.has("overview") ||
    loadedTabs.has("assessment") ||
    loadedTabs.has("interview") ||
    loadedTabs.has("confirmation");

  const businessJourney: BusinessJourneyResult =
    panelsReadyForJourney || !shellJourney
      ? deriveBusinessJourney(
          businessJourneySnapshotFromPanels({
            application,
            documentCompleteness,
            eligibilityDetail,
            assessmentPanel,
            interviewPanel,
            selectionPanel,
            offerPanel,
            confirmationPanel,
            handoverPanel,
            counsellorDiscussionStatus: counsellorPanel.discussion?.status ?? null,
            feeDiscussionStatus: feePanel.discussion?.status ?? null,
            metAttempts: r1MetAttempts,
            r1Decision: r1Decision?.decision ?? null,
            stageWaivers: stageEvidence.activeWaivers,
          }),
        )
      : shellJourney;

  useEffect(() => {
    if (!deferTabPanels || !businessJourney.nextAction?.tabId) return;
    const prefetch = detailTabFromJourneyTabId(businessJourney.nextAction.tabId);
    if (prefetch === activeTab || loadedTabs.has(prefetch)) return;
    const handle = window.setTimeout(() => {
      void loadTab(prefetch);
    }, 400);
    return () => window.clearTimeout(handle);
  }, [activeTab, businessJourney.nextAction?.tabId, deferTabPanels, loadTab, loadedTabs]);

  const stages = businessJourney.rounds;
  const nextAction = businessJourney.nextAction;
  const currentStage = businessJourney.currentRound;
  const blockers = blockersFromStages(stages);
  const docsSummary = documentCompleteness.summary;

  function selectDetailTab(tabId: string) {
    const next = detailTabFromJourneyTabId(tabId);
    setActiveTab(next);
    const params = new URLSearchParams(window.location.search);
    if (next === "overview") params.delete("tab");
    else params.set("tab", next);
    const qs = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      qs ? `${window.location.pathname}?${qs}` : window.location.pathname,
    );
    void loadTab(next);
  }

  function openNextActionWorkflow() {
    const kind = workflowOverlayFromTabId(nextAction.tabId);
    if (!kind) {
      selectDetailTab(nextAction.tabId);
      return;
    }
    openWorkflowOverlay(kind);
  }

  function wrapTabContent(tab: ApplicationDetailTabId, content: React.ReactElement | null) {
    if (!deferTabPanels) return content;
    if (tabLoading === tab && !loadedTabs.has(tab)) {
      return <IssmLoader variant="section" label="Loading section…" />;
    }
    return content;
  }

  function handleMoreAction(action: ApplicationDetailMoreAction) {
    if (action === "email") {
      openStudentEmail("APPLICATION");
      return;
    }
    if (action === "custom-email") {
      setWorkflowOverlay(null);
      setEmailComposerOpen(false);
      setCustomEmailOpen(true);
      return;
    }
    if (action === "manage-stage") {
      if (!canOpenManageStage) return;
      openWorkflowOverlay("manage-stage");
      return;
    }
    if (action === "journey") {
      openWorkflowOverlay("journey");
      return;
    }
    if (action === "history") {
      openWorkflowOverlay("history");
      return;
    }
    if (action === "documents") {
      openWorkflowOverlay("documents");
    }
  }

  const [updateResult, updateAction, updatePending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await updateDraftApplicationAction(formData);
      if (result.ok) {
        setEditing(false);
        router.refresh();
      }
      return result;
    },
    null,
  );
  useActionResultToast(updateResult);

  const [submitResult, submitAction, submitPending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await submitApplicationAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(submitResult);

  const [cancelResult, cancelAction, cancelPending] = useActionState(
    async (_prev: AdmissionsCrmActionResult | null, formData: FormData) => {
      const result = await cancelApplicationAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(cancelResult);

  const [univResult, univAction, univPending] = useActionState(
    async (
      _prev: AdmissionsAwardingUniversityActionResult | null,
      formData: FormData,
    ) => {
      const result = await setApplicationAwardingUniversityAction(formData);
      if (result.ok) router.refresh();
      return result;
    },
    null,
  );
  useActionResultToast(univResult);

  const universityLocked = confirmationPanel.confirmation?.status === "CONFIRMED";
  const blockingOffer =
    offerPanel.offers.find((offer) => offer.status === "ACCEPTED") ??
    offerPanel.offers.find((offer) => offer.status === "ISSUED") ??
    null;
  const acceptedOffer = blockingOffer;
  const universityChangeBlockedByOffer = Boolean(blockingOffer);
  const canEditAwardingUniversity =
    canChangeAwardingUniversity && !universityLocked && !universityChangeBlockedByOffer;

  const historyItems = timelineItems.map((item) => ({
    id: item.id,
    title: item.title,
    detail: item.detail,
    meta: [formatDateTime(item.occurredAt, institutionTimeZone), item.actorLabel, item.status]
      .filter(Boolean)
      .join(" · "),
    tone: item.tone,
  }));

  const overview = (
    <div className="grid gap-3 md:grid-cols-2">
      <AdmissionsSectionCard title="Applicant">
        <dl className="grid gap-2 text-sm">
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Email</dt>
            <dd className="m-0">{application.applicant_email}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Mobile</dt>
            <dd className="m-0">{application.applicant_mobile}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Alternate mobile
            </dt>
            <dd className="m-0">{application.applicant_alternate_mobile ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Date of birth
            </dt>
            <dd className="m-0">
              {formatDateOnly(application.applicant_date_of_birth, institutionTimeZone)}
            </dd>
          </div>
        </dl>
      </AdmissionsSectionCard>
      <AdmissionsSectionCard title="Programme / Intake">
        <dl className="grid gap-2 text-sm">
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Campus
            </dt>
            <dd className="m-0 font-semibold" data-campus-readonly="true">
              {campusLabel || "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Programme
            </dt>
            <dd className="m-0 font-semibold">
              {application.programme_code} — {application.programme_name}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Intake</dt>
            <dd className="m-0">{application.intake_name}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Awarding University
            </dt>
            <dd className="m-0 font-semibold">
              {formatNamedCode(
                application.awarding_university_name,
                application.awarding_university_code,
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Cycle</dt>
            <dd className="m-0">{application.cycle_name}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Offering status
            </dt>
            <dd className="m-0">{application.offering_status}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Created</dt>
            <dd className="m-0">{formatDateTime(application.created_at, institutionTimeZone)}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Submitted
            </dt>
            <dd className="m-0">{formatDateTime(application.submitted_at, institutionTimeZone)}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
              Portfolio owner
            </dt>
            <dd className="m-0">
              {currentOwnerName ??
                (application.assigned_to_user_id ? "Assigned counsellor" : "Unassigned")}
            </dd>
          </div>
          {application.application_fee_payment ? (
            <div>
              <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                Application Fee
              </dt>
              <dd className="m-0 flex flex-wrap items-center gap-2 font-semibold">
                <AdmissionsStatusBadge
                  label={
                    formatApplicationFeeAmount(
                      application.application_fee_payment.amount_paid,
                      application.application_fee_payment.currency,
                    )
                      ? `PAID ${formatApplicationFeeAmount(
                          application.application_fee_payment.amount_paid,
                          application.application_fee_payment.currency,
                        )}`
                      : "PAID"
                  }
                  tone="success"
                />
                {application.application_fee_payment.gateway ||
                application.application_fee_payment.gateway_status_code ? (
                  <span className="text-xs font-normal text-[var(--issm-muted)]">
                    {[
                      application.application_fee_payment.gateway,
                      application.application_fee_payment.gateway_status_code,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  </span>
                ) : null}
                {application.application_fee_payment.payment_reference ? (
                  <span className="font-mono text-xs font-normal text-[var(--issm-muted)]">
                    Ref: {application.application_fee_payment.payment_reference}
                  </span>
                ) : null}
              </dd>
            </div>
          ) : null}
        </dl>
      </AdmissionsSectionCard>
      {canAssignOwner ? (
        <AdmissionsSectionCard title="Ownership" className="md:col-span-2">
          <div className="flex flex-wrap items-center gap-3">
            <p className="m-0 text-sm text-[var(--issm-muted)]">
              Direct website applications stay admin-only until assigned. Assignment does not create
              a lead or applicant.
            </p>
            <Button type="button" variant="outline" onClick={() => setOwnerDialogOpen(true)}>
              {application.assigned_to_user_id ? "Reassign owner" : "Assign owner"}
            </Button>
          </div>
          <ApplicationOwnerAssignDialog
            open={ownerDialogOpen}
            onClose={() => setOwnerDialogOpen(false)}
            applicationId={application.id}
            applicationLabel={application.application_number}
            currentOwnerId={application.assigned_to_user_id ?? null}
            currentOwnerName={currentOwnerName}
            staffOptions={ownerStaffOptions}
          />
        </AdmissionsSectionCard>
      ) : null}
      {canManageApplications ? (
        <AdmissionsSectionCard title="Application actions" className="md:col-span-2">
          <div className="space-y-4">
            {application.status === "DRAFT" ? (
              <>
                {!editing ? (
                  <Button type="button" variant="outline" onClick={() => setEditing(true)}>
                    Edit draft
                  </Button>
                ) : (
                  <form data-issm-confirm="save" action={updateAction} className="space-y-3">
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="id" value={application.id} />
                    <AdmissionsField id="draft-campus" label="Campus">
                      <p className="m-0 text-sm font-semibold" data-campus-readonly="true">
                        {campusLabel || "—"}
                      </p>
                    </AdmissionsField>
                    <AdmissionsField
                      id="admissionProgramOfferingId"
                      label="Programme offering"
                      required
                    >
                      <select
                        id="admissionProgramOfferingId"
                        name="admissionProgramOfferingId"
                        required
                        className={admissionsControlClassName}
                        defaultValue={application.admission_program_offering_id}
                      >
                        {openOfferings.map((offering) => (
                          <option key={offering.id} value={offering.id}>
                            {offering.label}
                          </option>
                        ))}
                        {!openOfferings.some(
                          (offering) => offering.id === application.admission_program_offering_id,
                        ) ? (
                          <option value={application.admission_program_offering_id}>
                            Current offering (may no longer be OPEN)
                          </option>
                        ) : null}
                      </select>
                    </AdmissionsField>
                    <AdmissionsField id="awardingUniversityId" label="Awarding University">
                      {offeringUniversities.length === 0 ? (
                        <p className="m-0 text-sm text-amber-800">
                          No ACTIVE awarding universities are mapped to this offering. Configure
                          them in Admissions Setup.
                        </p>
                      ) : (
                        <select
                          id="awardingUniversityId"
                          name="awardingUniversityId"
                          required={offeringUniversities.length > 1}
                          className={admissionsControlClassName}
                          defaultValue={
                            application.awarding_university_id ??
                            (offeringUniversities.length === 1
                              ? offeringUniversities[0].id
                              : "")
                          }
                        >
                          {offeringUniversities.length > 1 ? (
                            <option value="" disabled>
                              Select awarding university
                            </option>
                          ) : null}
                          {offeringUniversities.map((university) => (
                            <option key={university.id} value={university.id}>
                              {university.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </AdmissionsField>
                    {updateResult && !updateResult.ok ? (
                      <p className="text-sm text-red-700" role="alert">
                        {updateResult.message}
                      </p>
                    ) : null}
                    <div className="flex gap-2">
                      <Button type="submit" disabled={updatePending} loading={updatePending} loadingLabel="Saving…">
                        Save draft
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setEditing(false)}>
                        Cancel edit
                      </Button>
                    </div>
                  </form>
                )}
              </>
            ) : null}

            {allowed.includes("SUBMITTED") ? (
              <form data-issm-confirm="save" action={submitAction} className="space-y-2">
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="id" value={application.id} />
                {submitResult && !submitResult.ok ? (
                  <p className="text-sm text-red-700" role="alert">
                    {submitResult.message}
                  </p>
                ) : null}
                <Button type="submit" disabled={submitPending} loading={submitPending} loadingLabel="Submitting…">
                  Submit application
                </Button>
              </form>
            ) : null}

            {allowed.includes("CANCELLED") ? (
              <form data-issm-confirm="save" action={cancelAction} className="space-y-2">
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="id" value={application.id} />
                {cancelResult && !cancelResult.ok ? (
                  <p className="text-sm text-red-700" role="alert">
                    {cancelResult.message}
                  </p>
                ) : null}
                <Button type="submit" variant="outline" disabled={cancelPending} loading={cancelPending} loadingLabel="Cancelling…">
                  Cancel application
                </Button>
              </form>
            ) : null}

            {canEditAwardingUniversity ? (
              <form data-issm-confirm="save" action={univAction} className="space-y-3 rounded-[2px] border border-[var(--issm-line)] p-3">
                <input type="hidden" name="institutionId" value={institutionId} />
                <input type="hidden" name="applicationId" value={application.id} />
                <p className="m-0 text-sm font-semibold">Change awarding university</p>
                <p className="m-0 text-xs text-[var(--issm-muted)]">
                  Issued or accepted offers must be withdrawn before university can change. A new
                  offer and acceptance are required afterward.
                </p>
                <AdmissionsField id="change-awardingUniversityId" label="Awarding University" required>
                  {offeringUniversities.length === 0 ? (
                    <p className="m-0 text-sm text-amber-800">
                      No ACTIVE awarding universities mapped to this offering.
                    </p>
                  ) : (
                    <select
                      id="change-awardingUniversityId"
                      name="awardingUniversityId"
                      required
                      className={admissionsControlClassName}
                      defaultValue={application.awarding_university_id ?? ""}
                    >
                      <option value="" disabled>
                        Select awarding university
                      </option>
                      {offeringUniversities.map((university) => (
                        <option key={university.id} value={university.id}>
                          {university.name}
                        </option>
                      ))}
                    </select>
                  )}
                </AdmissionsField>
                <AdmissionsField id="change-university-reason" label="Reason (optional)">
                  <input
                    id="change-university-reason"
                    name="reason"
                    maxLength={500}
                    className={admissionsControlClassName}
                  />
                </AdmissionsField>
                {univResult && !univResult.ok ? (
                  <p className="text-sm text-red-700" role="alert">
                    {univResult.message}
                  </p>
                ) : null}
                {univResult?.ok ? (
                  <p className="text-sm text-emerald-700" role="status">
                    {univResult.message}
                  </p>
                ) : null}
                <Button
                  type="submit"
                  variant="outline"
                  disabled={univPending || offeringUniversities.length === 0}
                 loading={univPending} loadingLabel="Updating…">
                  Update awarding university
                </Button>
              </form>
            ) : null}
            {universityLocked ? (
              <p className="text-xs text-[var(--issm-muted)]">
                Awarding university is locked after confirmation.
              </p>
            ) : null}
            {canChangeAwardingUniversity &&
            !universityLocked &&
            universityChangeBlockedByOffer ? (
              <p className="text-xs text-[var(--issm-muted)]">
                Withdraw the {blockingOffer?.status.toLowerCase()} offer ({blockingOffer?.offer_number})
                before changing awarding university, then issue a new offer.
              </p>
            ) : null}

            {application.status === "CANCELLED" ? (
              <p className="text-sm text-[var(--issm-muted)]">
                This application is cancelled. No further transitions are available.
              </p>
            ) : null}
          </div>
        </AdmissionsSectionCard>
      ) : (
        <p className="text-sm text-[var(--issm-muted)] md:col-span-2">
          Your Admissions role can view this application but cannot change it.
        </p>
      )}
    </div>
  );

  function renderDocumentsPanel() {
    return (
      <ApplicationDocumentsPanel
        applicationId={application.id}
        institutionId={institutionId}
        items={documentChecklist}
        completeness={documentCompleteness}
        canUpload={canUploadDocuments}
        canVerify={canVerifyDocuments}
        canRequestDocuments={canRequestDocuments}
        formAttachments={formAttachments}
        documentRecoveryEnabled={documentRecoveryEnabled}
        onRefresh={refreshActiveTab}
      />
    );
  }

  function renderEligibilityPanel(opts?: { embedded?: boolean; showIdentity?: boolean }) {
    return (
      <ApplicationEligibilityPanel
        applicationId={application.id}
        institutionId={institutionId}
        detail={eligibilityDetail}
        canReview={canReviewEligibility}
        embedded={opts?.embedded}
        identityLabel={opts?.showIdentity ? identityLabel : undefined}
        onRefresh={refreshActiveTab}
      />
    );
  }

  function renderAssessmentPanel() {
    return (
      <div className="space-y-4">
        <StageContactActions
          stage="MET"
          label="MET assessment"
          canSend={canSendStudentRecordEmail}
          mobile={application.applicant_mobile}
          whatsappHref={whatsappHref}
          onEmail={openStudentEmail}
        />
        <ApplicationMetPanel
          applicationId={application.id}
          applicantLabel={identityLabel}
          tests={metPublishedTests}
          attempts={metAttempts}
          emailTemplates={metEmailTemplates}
          notices={communicationJobs}
          canSend={canManageApplications && canScheduleAssessments}
          applicationReady={application.status !== "DRAFT" && application.status !== "CANCELLED"}
          onRefresh={refreshActiveTab}
        />
        <ApplicationAssessmentPanel
          applicationId={application.id}
          institutionId={institutionId}
          panel={assessmentPanel}
          canSchedule={canScheduleAssessments}
          canEvaluate={canEvaluateAssessments}
          onRefresh={refreshActiveTab}
        />
      </div>
    );
  }

  function renderInterviewPanel() {
    return (
      <div className="space-y-4">
        <StageContactActions
          stage="INTERVIEW"
          label="Personal interview"
          canSend={canSendStudentRecordEmail}
          mobile={application.applicant_mobile}
          whatsappHref={whatsappHref}
          onEmail={openStudentEmail}
        />
        <ApplicationInterviewPanel
          applicationId={application.id}
          institutionId={institutionId}
          panel={interviewPanel}
          eligiblePanelMembers={eligiblePanelMembers}
          interviewInvitationTemplates={interviewInvitationTemplates}
          institutionTimeZone={institutionTimeZone}
          canSchedule={canScheduleInterviews}
          canManage={canManageInterviews}
          onRefresh={refreshActiveTab}
        />
      </div>
    );
  }

  function renderCounsellingPanel() {
    const activeOffer =
      offerPanel.offers.find((o) => o.status === "ACCEPTED") ??
      offerPanel.offers.find((o) => o.status === "ISSUED") ??
      offerPanel.offers[0] ??
      null;
    const canConfirmDirectly =
      activeOffer?.status === "ACCEPTED" &&
      feePanel.discussion?.status === "COMPLETED" &&
      Boolean(externalBookingAck?.acknowledged);

    return (
      <div className="space-y-4">
        <ApplicationCounsellorPanel
          applicationId={application.id}
          institutionId={institutionId}
          panel={counsellorPanel}
          canManage={canManageApplications}
          onRefresh={refreshActiveTab}
        />
        <UnifiedCounsellingOfferCard
          applicationId={application.id}
          offerId={activeOffer?.id ?? null}
          offerNumber={activeOffer?.offer_number ?? null}
          offerStatus={activeOffer?.status ?? null}
          canConfirmDirectly={canConfirmDirectly}
        />
      </div>
    );
  }

  function renderSelectionPanel() {
    return (
      <ApplicationSelectionPanel
        applicationId={application.id}
        institutionId={institutionId}
        panel={selectionPanel}
        canManage={canManageSelection}
        onRefresh={refreshActiveTab}
      />
    );
  }

  function renderFeesPanel() {
    return (
      <div className="space-y-4">
        <ApplicationFeePanel
          applicationId={application.id}
          institutionId={institutionId}
          panel={feePanel}
          canManage={canManageApplications}
          selectionSelected={selectionPanel.decision?.decision === "SELECTED"}
          onRefresh={refreshActiveTab}
        />
        {externalBookingAck ? (
          <ExternalBookingAcknowledgementCard
            applicationId={application.id}
            acknowledgement={externalBookingAck}
            onSaved={refreshActiveTab}
          />
        ) : null}
      </div>
    );
  }

  function renderOfferPanel() {
    return (
      <div className="space-y-3">
        <StageContactActions
          stage="OFFER"
          label="Offer"
          canSend={canSendStudentRecordEmail}
          mobile={application.applicant_mobile}
          whatsappHref={whatsappHref}
          onEmail={openStudentEmail}
        />
        <ApplicationOfferPanel
          applicationId={application.id}
          institutionId={institutionId}
          panel={offerPanel}
          canManage={canManageOffers}
          onRefresh={refreshActiveTab}
        />
      </div>
    );
  }

  function renderConfirmationPanel() {
    return (
      <div className="space-y-3">
        <StageContactActions
          stage="ADMISSION"
          label="Admission confirmation"
          canSend={canSendStudentRecordEmail}
          mobile={application.applicant_mobile}
          whatsappHref={whatsappHref}
          onEmail={openStudentEmail}
        />
        <ApplicationAdmissionPanel
          applicationId={application.id}
          institutionId={institutionId}
          panel={confirmationPanel}
          canManage={canManageConfirmations}
          awardingUniversityName={application.awarding_university_name}
          awardingUniversityId={application.awarding_university_id}
          offeringUniversities={offeringUniversities}
          canSetAwardingUniversity={canChangeAwardingUniversity || canManageConfirmations}
          programmeName={application.programme_name}
          intakeName={application.intake_name}
          offerNumber={acceptedOffer?.offer_number ?? offerPanel.confirmation.offerNumber}
          onRefresh={refreshActiveTab}
        />
      </div>
    );
  }

  function renderHandoverPanel() {
    return (
      <ApplicationStudentHandoverPanel
        applicationId={application.id}
        institutionId={institutionId}
        panel={handoverPanel}
        canManage={canManageConfirmations}
        onRefresh={refreshActiveTab}
      />
    );
  }

  function renderCommunicationsPanel() {
    return (
      <CommunicationsHistorySection jobs={communicationJobs} canRetry={canRetryCommunications} />
    );
  }

  function renderHistoryPanel() {
    return (
      <AdmissionsTimeline
        items={historyItems}
        empty="No recorded history events for this application yet."
      />
    );
  }

  const workflowOverlayContent =
    workflowOverlay === "eligibility" ? (
      renderEligibilityPanel({ embedded: true, showIdentity: true })
    ) : workflowOverlay === "documents" ? (
      renderDocumentsPanel()
    ) : workflowOverlay === "assessment" ? (
      renderAssessmentPanel()
    ) : workflowOverlay === "interview" ? (
      renderInterviewPanel()
    ) : workflowOverlay === "counselling" ? (
      renderCounsellingPanel()
    ) : workflowOverlay === "selection" ? (
      renderSelectionPanel()
    ) : workflowOverlay === "fees" ? (
      renderFeesPanel()
    ) : workflowOverlay === "offer" ? (
      renderOfferPanel()
    ) : workflowOverlay === "confirmation" ? (
      renderConfirmationPanel()
    ) : workflowOverlay === "handover" ? (
      renderHandoverPanel()
    ) : workflowOverlay === "communications" ? (
      renderCommunicationsPanel()
    ) : workflowOverlay === "history" ? (
      renderHistoryPanel()
    ) : workflowOverlay === "manage-stage" ? (
      <ApplicationStageAdministrationPanel
        applicationId={application.id}
        institutionId={institutionId}
        currentStageLabel={currentStage?.label ?? "—"}
        evidence={stageEvidence}
        history={stageEvents}
        embedded
        onRefresh={refreshActiveTab}
      />
    ) : workflowOverlay === "journey" ? (
      <AdmissionsApplicationProgress
        stages={stages}
        interactive
        orientation="vertical"
        compact
        title="Stages"
        onAfterSelect={closeWorkflowOverlay}
      />
    ) : null;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <AdmissionsPageHeader
        size="compact"
        className="mb-3"
        leading={<AdmissionsBackButton fallbackHref="/admissions/applications" />}
        title={applicantName}
        description={`${application.application_number} · ${application.programme_code} — ${application.programme_name}`}
        meta={
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <AdmissionsStatusBadge
              domain="application"
              value={application.status}
              tone={toneForApplicationStatus(application.status)}
            />
            <span className="rounded-md border border-[var(--issm-brand)]/25 bg-[var(--issm-brand-soft)] px-1.5 py-0.5 font-semibold text-[var(--issm-navy)]">
              {currentStage?.label ?? "—"}
            </span>
            {application.intake_name ? (
              <span className="text-[var(--issm-muted)]">{application.intake_name}</span>
            ) : null}
            <span className="text-[10px] text-[var(--issm-muted)]">{roleLabel}</span>
          </div>
        }
        actions={
          <ApplicationDetailMoreMenu
            applicantHref={`/admissions/applicants/${application.applicant_id}`}
            canSendEmail={canSendStudentRecordEmail}
            canWriteCustomEmail={canWriteCustomEmailContent}
            canManageStages={canOpenManageStage}
            onAction={handleMoreAction}
          />
        }
      />

      <StudentEmailComposer
        key={emailComposerKey}
        open={emailComposerOpen}
        onClose={() => setEmailComposerOpen(false)}
        stage={emailStage}
        studentName={applicantName || application.application_number}
        stageLabel={currentStage?.label ?? application.status}
        recipientEmail={application.applicant_email}
        contextLabel={`${application.application_number} · ${application.programme_name}`}
        leadId={null}
        applicationId={application.id}
        canSchedule={canScheduleStudentRecordEmail}
      />
      <ManualEmailComposer
        open={customEmailOpen}
        onClose={() => setCustomEmailOpen(false)}
        moduleCode="ADMISSIONS"
        recordLabel={applicantName || application.application_number}
        suggestedTo={application.applicant_email}
        leadId={null}
        applicationId={application.id}
        canWriteCustom={canWriteCustomEmailContent}
      />

      <section
        className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 shadow-[var(--issm-shadow-soft)] sm:p-3.5"
        data-next-action-card="true"
      >
        <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-center">
          <div className="min-w-0">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Current stage · Next action
            </p>
            <p className="m-0 mt-1 text-[15px] font-bold text-[var(--issm-ink)]">
              {currentStage?.label ?? "—"}
            </p>
            <p className="m-0 mt-0.5 text-[13px] font-semibold text-[var(--issm-navy)]">
              {nextAction.label}
            </p>
            {currentStage?.detail ? (
              <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">{currentStage.detail}</p>
            ) : (
              <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
                {labelAdmissionStatus("application", application.status)}
              </p>
            )}
            <p className="m-0 mt-2 text-[12px] text-[var(--issm-muted)]">
              Documents · {docsSummary} · {documentCompleteness.requiredVerified}/
              {documentCompleteness.requiredTotal} verified
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            className="h-10 w-full sm:w-auto"
            onClick={openNextActionWorkflow}
            data-primary-next-action="true"
          >
            {nextAction.label}
          </Button>
        </div>
      </section>

      {blockers.length > 0 ? (
        <div
          className="rounded-lg border border-[var(--issm-danger)]/30 bg-[var(--issm-danger)]/5 px-3 py-2.5 text-sm text-[var(--issm-danger)]"
          role="status"
        >
          <p className="m-0 text-[10px] font-semibold uppercase tracking-wide">Blockers</p>
          <ul className="m-0 mt-1 list-disc pl-4">
            {blockers.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <SourceAttributionPanel
        attribution={sourceAttribution}
        summaryOnly
        canChangePrimary={canChangePrimarySource}
        institutionId={institutionId}
        sourceOptions={leadSourceOptions}
        currentPrimarySourceId={currentPrimarySourceId}
      />

      <ApplicationWorkflowOverlay
        kind={workflowOverlay}
        open={workflowOverlay != null}
        onClose={closeWorkflowOverlay}
        identityLabel={identityLabel}
        tabFallbackId={
          workflowOverlay === "assessment" ||
          workflowOverlay === "documents" ||
          workflowOverlay === "interview"
            ? workflowOverlay === "assessment"
              ? "assessment"
              : workflowOverlay
            : null
        }
      >
        {workflowOverlayContent}
      </ApplicationWorkflowOverlay>

      <AdmissionsTabs
        defaultTabId="overview"
        syncToUrl
        onTabChange={(tabId) => setActiveTab(detailTabFromJourneyTabId(tabId))}
        tabs={[
          {
            id: "overview",
            label: "Overview",
            content: (
              <div className="space-y-3">
                {overview}
                {deferTabPanels && tabLoading === "overview" && !loadedTabs.has("overview") ? (
                  <IssmLoader variant="section" label="Loading assessment status…" />
                ) : (
                  <>
                    <ApplicationAssessmentResultsSummary
                      summary={assessmentResultsFromApplication({
                        canScheduleAssessments,
                        canEvaluateAssessments,
                        metAttempts,
                        panel: assessmentPanel,
                        r1Decision: r1Decision?.decision ?? null,
                        r1WaiverReason:
                          r1Decision?.decision === "NOT_REQUIRED" ? r1Decision.reason : null,
                      })}
                      onViewDetails={() => openWorkflowOverlay("assessment")}
                      assignCounsellorHref={
                        sourceAttribution.leadId
                          ? `/admissions/leads/${sourceAttribution.leadId}`
                          : null
                      }
                    />
                    {application.status !== "DRAFT" && application.status !== "CANCELLED" ? (
                      <ApplicationR1ProgressionPanel
                        applicationId={application.id}
                        institutionId={institutionId}
                        evaluation={r1Evaluation}
                        canCompleteR1={canEvaluateAssessments}
                        canWaiveR1={canWaiveR1}
                        waiverReason={
                          r1Decision?.decision === "NOT_REQUIRED" ? r1Decision.reason : null
                        }
                        onRefresh={refreshActiveTab}
                      />
                    ) : null}
                  </>
                )}
              </div>
            ),
          },
          {
            id: "documents",
            label: "Documents",
            badge: `${documentCompleteness.requiredVerified}/${documentCompleteness.requiredTotal}`,
            content: wrapTabContent("documents", renderDocumentsPanel()),
          },
          {
            id: "eligibility",
            label: "Eligibility",
            content: wrapTabContent("eligibility", renderEligibilityPanel()),
          },
          {
            id: "assessment",
            label: "Assessment",
            content: wrapTabContent("assessment", renderAssessmentPanel()),
          },
          {
            id: "interview",
            label: "Interview",
            content: wrapTabContent("interview", renderInterviewPanel()),
          },
          {
            id: "counselling",
            label: "Counselling",
            content: wrapTabContent("counselling", renderCounsellingPanel()),
          },
          {
            id: "selection",
            label: "Selection",
            content: wrapTabContent("selection", renderSelectionPanel()),
          },
          {
            id: "fees",
            label: "Fees",
            content: wrapTabContent("fees", renderFeesPanel()),
          },
          {
            id: "offer",
            label: "Offer",
            content: wrapTabContent("offer", renderOfferPanel()),
          },
          {
            id: "confirmation",
            label: "Confirmation",
            content: wrapTabContent("confirmation", renderConfirmationPanel()),
          },
          {
            id: "handover",
            label: "Handover",
            content: wrapTabContent("handover", renderHandoverPanel()),
          },
          {
            id: "communications",
            label: "Communications",
            content: wrapTabContent("communications", renderCommunicationsPanel()),
          },
          {
            id: "history",
            label: "History",
            content: wrapTabContent(
              "history",
              <AdmissionsSectionCard title="Activity timeline">
                {renderHistoryPanel()}
              </AdmissionsSectionCard>,
            ),
          },
        ]}
      />
    </div>
  );
}

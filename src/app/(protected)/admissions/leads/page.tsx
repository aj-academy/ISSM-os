import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsLeadsWorkspace } from "@/components/admissions/leads-workspace";
import { AdmissionsLoadingState } from "@/components/admissions/ui";
import type { LeadWorkspaceDeskData } from "@/components/admissions/lead-workspace-drawer";
import { deriveApplicationLifecycleStages } from "@/lib/admissions/lifecycle-stages";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { getServerEnv } from "@/lib/env/server";
import { isAppError } from "@/lib/errors/app-error";
import {
  commandCenterListSuppressions,
  isCommandCenterFilterEmpty,
  parseCommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import { encodeLeadDeskSortParam } from "@/lib/admissions/lead-desk-table";
import { admissionsLeadsListQuerySchema } from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getApplication } from "@/server/services/admissions/applications";
import { getApplicationDocumentChecklist } from "@/server/services/admissions/application-documents";
import { getApplicationAssessmentPanel } from "@/server/services/admissions/assessment-attempts";
import { getEligibilityReview } from "@/server/services/admissions/eligibility-reviews";
import { getApplicationInterviewPanel } from "@/server/services/admissions/interviews";
import { getApplicationSelectionPanel } from "@/server/services/admissions/selection";
import { getApplicationOfferPanel } from "@/server/services/admissions/offers";
import { getApplicationConfirmationPanel } from "@/server/services/admissions/admission-confirmations";
import { getApplicationHandoverPanel } from "@/server/services/admissions/student-handover";
import { listCommunicationJobs } from "@/server/services/admissions/communications/jobs";
import { listCallsForLead } from "@/server/services/admissions/lead-calls";
import { listCrmEvents } from "@/server/services/admissions/crm-events";
import {
  getLead,
  listLeadFollowups,
  listLeads,
  searchLeadDuplicates,
} from "@/server/services/admissions/leads";
import {
  listAssignmentEvents,
  listRecentAssignmentHistory,
} from "@/server/services/admissions/lead-assignment";
import { commandCenterDrillDownForParams } from "@/server/services/admissions/command-center-population";
import type { LeadQueueCounts } from "@/components/admissions/leads-workspace";
import type { LeadListSourceExtras } from "@/lib/admissions/lead-list-presentation";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type DrillOpts = {
  leadIds: string[];
  suppressSource?: boolean;
  suppressStatus?: boolean;
  suppressProgramme?: boolean;
  suppressCreated?: boolean;
} | null;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function toLoadFailureMessage(error: unknown, fallback: string) {
  return isAppError(error) ? error.safeMessage : fallback;
}

async function loadDeskData(
  leadId: string,
  canManageLeadOps: boolean,
): Promise<LeadWorkspaceDeskData | null> {
  try {
    const lead = await getLead(leadId);
    const [followups, calls, crmEvents, assignmentEvents] = await Promise.all([
      listLeadFollowups(leadId),
      listCallsForLead({ leadId }),
      listCrmEvents(leadId),
      listAssignmentEvents(leadId).catch(() => []),
    ]);
    let communicationJobs: LeadWorkspaceDeskData["communicationJobs"] = [];
    if (canManageLeadOps) {
      try {
        communicationJobs = await listCommunicationJobs({ leadId, limit: 20 });
      } catch {
        communicationJobs = [];
      }
    }

    let applicationStages: LeadWorkspaceDeskData["applicationStages"] = null;
    let applicationNumber: string | null = null;
    let applicationStatus: string | null = null;

    if (lead.converted_application_id) {
      try {
        const applicationId = lead.converted_application_id;
        const [
          application,
          documentChecklist,
          eligibilityDetail,
          assessmentPanel,
          interviewPanel,
          selectionPanel,
          offerPanel,
          confirmationPanel,
          handoverPanel,
        ] = await Promise.all([
          getApplication(applicationId),
          getApplicationDocumentChecklist(applicationId),
          getEligibilityReview(applicationId),
          getApplicationAssessmentPanel(applicationId),
          getApplicationInterviewPanel(applicationId),
          getApplicationSelectionPanel(applicationId),
          getApplicationOfferPanel(applicationId),
          getApplicationConfirmationPanel(applicationId),
          getApplicationHandoverPanel(applicationId),
        ]);
        applicationNumber = application.application_number;
        applicationStatus = application.status;
        applicationStages = deriveApplicationLifecycleStages({
          application,
          documentCompleteness: documentChecklist.completeness,
          eligibilityDetail,
          assessmentPanel,
          interviewPanel,
          selectionPanel,
          offerPanel,
          confirmationPanel,
          handoverPanel,
        });
      } catch {
        applicationStages = null;
      }
    }

    return {
      lead,
      followups,
      calls,
      crmEvents,
      assignmentEvents,
      communicationJobs,
      applicationStages,
      applicationNumber,
      applicationStatus,
    };
  } catch {
    return null;
  }
}

export default async function AdmissionsLeadsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  return (
    <>
      <ShellPageChrome pageTitle="Leads" />
      <Suspense
        fallback={
          <AdmissionsLoadingState
            label="Loading Lead Desk…"
            className="min-h-[28rem]"
          />
        }
      >
        <AdmissionsLeadsWorkspaceLoader searchParams={searchParams} ctx={ctx} />
      </Suspense>
    </>
  );
}

async function AdmissionsLeadsWorkspaceLoader({
  searchParams,
  ctx,
}: {
  searchParams: SearchParams;
  ctx: Awaited<ReturnType<typeof guardAdmissionsStaffRoute>>;
}) {
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const query = admissionsLeadsListQuerySchema.parse({
    page: first(params.page),
    pageSize: first(params.pageSize),
    search: first(params.search),
    sort: first(params.sort),
    status: first(params.status),
    source: first(params.source),
    closingSource: first(params.closingSource),
    assignedToUserId: first(params.assignedToUserId),
    programmeId: first(params.programmeId),
    followUpDue: first(params.followUpDue),
    queue: first(params.queue),
    journey: first(params.journey),
    campaign: first(params.campaign),
    // Default Last 30 Days — date-bounded list hits created_at indexes and loads faster.
    createdPreset: first(params.createdPreset) ?? "LAST_30_DAYS",
    createdFrom: first(params.createdFrom),
    createdTo: first(params.createdTo),
    activityPreset: first(params.activityPreset),
    activityFrom: first(params.activityFrom),
    activityTo: first(params.activityTo),
    followUpPreset: first(params.followUpPreset),
    followUpFrom: first(params.followUpFrom),
    followUpTo: first(params.followUpTo),
    createdByUserId: first(params.createdByUserId),
    vendor: first(params.vendor),
    creationMethod: first(params.creationMethod),
    importPreset: first(params.importPreset),
    importFrom: first(params.importFrom),
    importTo: first(params.importTo),
  });
  if (!ctx.canManageLeadOps) {
    const queue = (query.queue ?? "").trim();
    if (
      !queue ||
      queue === "ALL" ||
      queue === "UNASSIGNED" ||
      queue === "ASSIGNED" ||
      queue === "HISTORY"
    ) {
      query.queue = "MY";
    }
  }
  const draftMobile = (first(params.draftMobile) ?? "").trim();
  const draftEmail = (first(params.draftEmail) ?? "").trim();
  const createMode = first(params.create) === "1";
  const deskId = (first(params.desk) ?? "").trim();

  let loadError: string | undefined;
  let leads = {
    rows: [] as Awaited<ReturnType<typeof listLeads>>["rows"],
    total: 0,
    page: 1,
    pageSize: query.pageSize,
    totalExact: false as boolean | undefined,
  };
  let deskData: LeadWorkspaceDeskData | null = null;
  let deskLoadFailed = false;
  let queueCounts: LeadQueueCounts = {
    ALL: 0,
    MY: 0,
    UNASSIGNED: 0,
    ASSIGNED: 0,
    NEEDS_FOLLOW_UP: 0,
    OVERDUE: 0,
    QUALIFIED: 0,
    CONVERTED: 0,
  };
  let queueCountsUnavailable = false;
  let assignmentHistory: Awaited<ReturnType<typeof listRecentAssignmentHistory>> = [];
  let drillOpts: DrillOpts = null;
  let duplicateLeads: Awaited<ReturnType<typeof searchLeadDuplicates>>["leads"] = [];
  let duplicateApplicants: Awaited<ReturnType<typeof searchLeadDuplicates>>["applicants"] =
    [];
  let restrictedDuplicateCount = 0;

  if (configured) {
    try {
      const commandFilters = parseCommandCenterFilters(params);
      const suppressions = commandCenterListSuppressions(commandFilters);
      const drill = isCommandCenterFilterEmpty(commandFilters)
        ? null
        : await commandCenterDrillDownForParams(params);
      drillOpts = drill
        ? {
            leadIds: drill.leadIds,
            suppressSource: suppressions.leadSource,
            suppressStatus: suppressions.leadStatus,
            suppressProgramme: suppressions.leadProgramme,
            suppressCreated: suppressions.leadCreated,
          }
        : null;

      // SSR critical path = current page only (skipCount/skipAttribution). Next page warms
      // on the client via prefetchDeskPage — do not await a second listLeads for HTML.
      // Exact totals/KPIs stay on client desk-bootstrap (skipList).
      const page1Promise = listLeads(
        {
          ...query,
          page: query.page,
          skipAttribution: true,
          skipCount: true,
        },
        drillOpts,
      );

      const criticalJobs: Array<Promise<unknown>> = [page1Promise];
      if (deskId) {
        criticalJobs.push(loadDeskData(deskId, ctx.canManageLeadOps));
      }
      if (query.queue === "HISTORY" && ctx.canManageLeadOps) {
        criticalJobs.push(listRecentAssignmentHistory(100));
      }
      if (draftMobile || draftEmail) {
        criticalJobs.push(
          searchLeadDuplicates({
            mobile: draftMobile || undefined,
            email: draftEmail || null,
          }),
        );
      }

      const outcomes = await Promise.allSettled(criticalJobs);
      let outcomeIndex = 0;

      const leadsOutcome = outcomes[outcomeIndex++] as PromiseSettledResult<
        Awaited<ReturnType<typeof listLeads>>
      >;

      if (leadsOutcome.status === "fulfilled") {
        leads = leadsOutcome.value;
      } else {
        leads = {
          rows: [],
          total: 0,
          page: query.page,
          pageSize: query.pageSize,
          totalExact: false,
        };
        loadError = toLoadFailureMessage(
          leadsOutcome.reason,
          "Leads could not be loaded.",
        );
      }

      if (deskId) {
        const deskOutcome = outcomes[outcomeIndex++] as PromiseSettledResult<
          LeadWorkspaceDeskData | null
        >;
        if (deskOutcome.status === "fulfilled") {
          deskData = deskOutcome.value;
          deskLoadFailed = deskOutcome.value === null;
        } else {
          deskLoadFailed = true;
        }
      }

      if (query.queue === "HISTORY" && ctx.canManageLeadOps) {
        const historyOutcome = outcomes[outcomeIndex++] as PromiseSettledResult<
          Awaited<ReturnType<typeof listRecentAssignmentHistory>>
        >;
        if (historyOutcome.status === "fulfilled") {
          assignmentHistory = historyOutcome.value;
        }
      }

      if (draftMobile || draftEmail) {
        const dupOutcome = outcomes[outcomeIndex++] as PromiseSettledResult<
          Awaited<ReturnType<typeof searchLeadDuplicates>>
        >;
        if (dupOutcome.status === "fulfilled") {
          duplicateLeads = dupOutcome.value.leads;
          duplicateApplicants = dupOutcome.value.applicants;
          restrictedDuplicateCount = dupOutcome.value.restrictedDuplicateCount ?? 0;
        }
      }
    } catch (error) {
      loadError = toLoadFailureMessage(error, "Leads could not be loaded.");
      queueCountsUnavailable = true;
      if (deskId) deskLoadFailed = true;
    }
  } else if (deskId) {
    deskLoadFailed = true;
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];
  const emailFrom = getServerEnv().EMAIL_FROM?.trim() ?? "";
  const institutionSenderLabel = emailFrom.includes("@")
    ? emailFrom
    : "Institution admissions sender";

  const sourceExtrasByLeadId: Record<string, LeadListSourceExtras> = {};
  const filterProps = {
    search: query.search,
    sort: encodeLeadDeskSortParam(query.sort),
    status: query.status,
    source: query.source,
    closingSource: query.closingSource,
    assignedToUserId: query.assignedToUserId,
    programmeId: query.programmeId,
    followUpDue: query.followUpDue,
    queue: query.queue,
    journey: query.journey,
    campaign: query.campaign,
    createdPreset: query.createdPreset,
    createdFrom: query.createdFrom,
    createdTo: query.createdTo,
    activityPreset: query.activityPreset,
    activityFrom: query.activityFrom,
    activityTo: query.activityTo,
    followUpPreset: query.followUpPreset,
    followUpFrom: query.followUpFrom,
    followUpTo: query.followUpTo,
    createdByUserId: query.createdByUserId,
    vendor: query.vendor,
    creationMethod: query.creationMethod,
    importPreset: query.importPreset,
    importFrom: query.importFrom,
    importTo: query.importTo,
  };

  return (
    <AdmissionsLeadsWorkspace
      leads={leads.rows}
      total={leads.total}
      listTotalExact={false}
      page={leads.page}
      pageSize={leads.pageSize}
      filters={filterProps}
      queueCounts={queueCounts}
      // Start unavailable so badges don't flash fake zeros before desk-bootstrap.
      queueCountsUnavailable={true}
      // Page 1 SSR lightweight; page 2 + exact counts/KPIs/catalogues warm on the client.
      deferredSlot={null}
      bootstrapClient
      createMode={createMode}
      staffOptions={[]}
      programmes={[]}
      openOfferings={[]}
      duplicateLeads={duplicateLeads}
      duplicateApplicants={duplicateApplicants}
      restrictedDuplicateCount={restrictedDuplicateCount}
      institutionId={ctx.session.user.institution_id}
      currentUserId={ctx.session.user.id}
      canManageLeads={ctx.canManageLeads}
      canManageLeadOps={ctx.canManageLeadOps}
      canAssignLeads={ctx.canAssignLeads}
      activeSources={[]}
      sourceExtrasByLeadId={sourceExtrasByLeadId}
      configured={configured}
      loadError={loadError}
      roleLabel={roleLabel}
      initialMode={createMode ? "create" : "list"}
      deskData={deskData}
      deskId={deskId}
      deskLoadFailed={deskLoadFailed}
      timeZone={null}
      canSendStudentRecordEmail={ctx.studentCommunication.canSendStudentRecordEmail}
      canScheduleStudentRecordEmail={ctx.studentCommunication.canScheduleStudentRecordEmail}
      canWriteCustomEmailContent={ctx.studentCommunication.canWriteCustomEmailContent}
      institutionSenderLabel={institutionSenderLabel}
      whatsAppProviderConfigured={false}
      assignmentHistory={assignmentHistory}
    />
  );
}

import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsLeadsWorkspace } from "@/components/admissions/leads-workspace";
import {
  LeadQueueSummaryCards,
  LeadQueueSummaryCardsSkeleton,
} from "@/components/admissions/lead-queue-cards";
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
import {
  admissionsAssignmentHistoryQuerySchema,
  admissionsLeadsListQuerySchema,
} from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  getApplication,
  listOpenOfferingsForApplications,
} from "@/server/services/admissions/applications";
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
import {
  listCrmEvents,
} from "@/server/services/admissions/crm-events";
import {
  countLeadQueues,
  getLead,
  listAssignableLeadStaff,
  listLeadFollowups,
  listLeads,
  searchLeadDuplicates,
} from "@/server/services/admissions/leads";
import {
  getAssignmentHistoryFilterOptions,
  listAssignmentEvents,
  listAssignmentHistoryPage,
} from "@/server/services/admissions/lead-assignment";
import { commandCenterDrillDownForParams } from "@/server/services/admissions/command-center-population";
import {
  listLeadSourceAttributionExtrasForLeads,
  listLeadSources,
} from "@/server/services/admissions/lead-sources";
import type { LeadQueueCounts } from "@/components/admissions/leads-workspace";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import type { LeadListSourceExtras } from "@/lib/admissions/lead-list-presentation";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function toLoadFailureMessage(error: unknown, fallback: string) {
  return isAppError(error) ? error.safeMessage : fallback;
}

async function loadDeskData(leadId: string, canManageLeadOps: boolean): Promise<LeadWorkspaceDeskData | null> {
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
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const query = admissionsLeadsListQuerySchema.parse({
    page: first(params.page),
    pageSize: first(params.pageSize),
    search: first(params.search),
    status: first(params.status),
    source: first(params.source),
    closingSource: first(params.closingSource),
    assignedToUserId: first(params.assignedToUserId),
    programmeId: first(params.programmeId),
    followUpDue: first(params.followUpDue),
    queue: first(params.queue),
    journey: first(params.journey),
    campaign: first(params.campaign),
    createdPreset: first(params.createdPreset),
    createdFrom: first(params.createdFrom),
    createdTo: first(params.createdTo),
    activityPreset: first(params.activityPreset),
    activityFrom: first(params.activityFrom),
    activityTo: first(params.activityTo),
    followUpPreset: first(params.followUpPreset),
    followUpFrom: first(params.followUpFrom),
    followUpTo: first(params.followUpTo),
  });
  if (!ctx.canManageLeadOps) {
    const queue = (query.queue ?? "").trim();
    if (!queue || queue === "ALL" || queue === "UNASSIGNED" || queue === "ASSIGNED") {
      query.queue = "MY";
    }
  }
  const historyQuery = admissionsAssignmentHistoryQuerySchema.parse({
    page: first(params.page),
    pageSize: first(params.pageSize),
    search: first(params.search),
    reassignmentStatus: first(params.reassignmentStatus),
    previousAssigneeId: first(params.previousAssigneeId),
    newAssigneeId: first(params.newAssigneeId),
    reassignedById: first(params.reassignedById),
    historyDateFrom: first(params.historyDateFrom),
    historyDateTo: first(params.historyDateTo),
    historySource: first(params.historySource),
    historyProgrammeId: first(params.historyProgrammeId),
  });
  const draftMobile = (first(params.draftMobile) ?? "").trim();
  const draftEmail = (first(params.draftEmail) ?? "").trim();
  const createMode = first(params.create) === "1";
  const deskId = (first(params.desk) ?? "").trim();

  let loadError: string | undefined;
  let leads = { rows: [] as Awaited<ReturnType<typeof listLeads>>["rows"], total: 0, page: 1, pageSize: query.pageSize };
  let staffOptions: Awaited<ReturnType<typeof listAssignableLeadStaff>> = [];
  let programmes: Array<{ id: string; code: string; name: string }> = [];
  let openOfferings: Awaited<ReturnType<typeof listOpenOfferingsForApplications>> = [];
  let duplicateLeads: Awaited<ReturnType<typeof searchLeadDuplicates>>["leads"] = [];
  let duplicateApplicants: Awaited<ReturnType<typeof searchLeadDuplicates>>["applicants"] = [];
  let deskData: LeadWorkspaceDeskData | null = null;
  let deskLoadFailed = false;
  const queueCounts: LeadQueueCounts = {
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
  let secondaryError: string | undefined;
  let activeSources: AdmissionLeadSourceOption[] = [];
  let sourceExtrasByLeadId: Record<string, LeadListSourceExtras> = {};
  let timeZone: string | null = null;
  let assignmentHistoryPage: Awaited<ReturnType<typeof listAssignmentHistoryPage>> = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: historyQuery.pageSize,
  };
  let assignmentHistoryFilterOptions: Awaited<ReturnType<typeof getAssignmentHistoryFilterOptions>> = {
    previousAssignees: [],
    newAssignees: [],
    reassignedBy: [],
    sources: [],
    programmes: [],
  };
  let drillOpts: {
    leadIds: string[];
    suppressSource?: boolean;
    suppressStatus?: boolean;
    suppressProgramme?: boolean;
    suppressCreated?: boolean;
  } | null = null;

  if (configured) {
    try {
      timeZone = await getInstitutionTimezone(ctx.session.user.institution_id);
    } catch {
      timeZone = null;
    }
  }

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

      // List rows first without blocking on secondary queue counts.
      // Primary list rows stream to the browser immediately, while queue counts
      // resolve independently inside a Suspense boundary without competing for
      // initial connection slots.
      if (query.queue === "HISTORY") {
        try {
          const [historyRes, optionsRes] = await Promise.all([
            listAssignmentHistoryPage(historyQuery),
            getAssignmentHistoryFilterOptions().catch(() => ({
              previousAssignees: [],
              newAssignees: [],
              reassignedBy: [],
              sources: [],
              programmes: [],
            })),
          ]);
          assignmentHistoryPage = historyRes;
          assignmentHistoryFilterOptions = optionsRes;
        } catch (error) {
          loadError = toLoadFailureMessage(error, "Reassignment history could not be loaded.");
        }
      } else {
        try {
          leads = await listLeads(query, drillOpts);
        } catch (error) {
          loadError = toLoadFailureMessage(error, "Leads could not be loaded.");
          queueCountsUnavailable = true;
        }
      }

      const supabase = await createAuthenticatedServerClient();
      // Secondary loads settle independently so a staff/source failure cannot wipe the list
      // or coerce failed KPI counts into genuine zeros (main Production hardening).
      const secondaryResults = await Promise.allSettled([
        listAssignableLeadStaff(),
        query.queue === "HISTORY"
          ? Promise.resolve([])
          : listOpenOfferingsForApplications(),
        supabase
          .from("programmes")
          .select("id, code, name")
          .eq("institution_id", ctx.session.user.institution_id)
          .eq("status", "ACTIVE")
          .order("code"),
        draftMobile || draftEmail
          ? searchLeadDuplicates({ mobile: draftMobile || undefined, email: draftEmail || null })
          : Promise.resolve({ leads: [], applicants: [] }),
        deskId ? loadDeskData(deskId, ctx.canManageLeadOps) : Promise.resolve(null),
        listLeadSources({ activeOnly: true }),
      ]);

      const [staffResult, offeringsResult, programmeResult, duplicatesResult, deskResult, sourcesResult] =
        secondaryResults;

      if (staffResult.status === "fulfilled") {
        staffOptions = staffResult.value;
      } else {
        secondaryError = toLoadFailureMessage(
          staffResult.reason,
          "Team filter options could not be loaded.",
        );
      }

      if (offeringsResult.status === "fulfilled") {
        openOfferings = offeringsResult.value;
      }

      if (programmeResult.status === "fulfilled") {
        if (programmeResult.value.error) {
          secondaryError = secondaryError ?? "Some filter options could not be loaded.";
        } else {
          programmes = (programmeResult.value.data ?? []) as typeof programmes;
        }
      } else {
        secondaryError = secondaryError ?? "Some filter options could not be loaded.";
      }

      if (duplicatesResult.status === "fulfilled") {
        duplicateLeads = duplicatesResult.value.leads;
        duplicateApplicants = duplicatesResult.value.applicants;
      }

      if (deskResult.status === "fulfilled") {
        deskData = deskResult.value;
        deskLoadFailed = Boolean(deskId) && deskResult.value === null;
      } else if (deskId) {
        deskLoadFailed = true;
      }

      if (sourcesResult.status === "fulfilled") {
        activeSources = sourcesResult.value;
      }

      if (!loadError && leads.rows.length > 0) {
        sourceExtrasByLeadId = await listLeadSourceAttributionExtrasForLeads(
          leads.rows.map((row: { id: string }) => row.id),
        ).catch(() => ({}));
      }

      if (query.queue === "HISTORY" && ctx.canManageLeadOps) {
        // Merge institution staff / active sources / programmes with actual DB history options
        // so managers can filter even before new sources/staff appear in history rows.
        const mergeStaff = (
          primary: Array<{ id: string; full_name: string }>,
          extra: Array<{ id: string; full_name: string }>,
        ) => {
          const map = new Map<string, { id: string; full_name: string }>();
          for (const item of [...primary, ...extra]) {
            if (!map.has(item.id)) map.set(item.id, item);
          }
          return [...map.values()].sort((a, b) => a.full_name.localeCompare(b.full_name));
        };
        const staffSimple = staffOptions.map((s) => ({ id: s.id, full_name: s.full_name }));
        const sourceMap = new Map<string, { code: string; name: string }>();
        for (const src of assignmentHistoryFilterOptions.sources) {
          sourceMap.set(src.code.toUpperCase(), src);
        }
        for (const src of activeSources) {
          const key = src.code.toUpperCase();
          if (!sourceMap.has(key)) sourceMap.set(key, { code: src.code, name: src.name });
        }
        const progMap = new Map<string, { id: string; code: string; name: string }>();
        for (const p of [...assignmentHistoryFilterOptions.programmes, ...programmes]) {
          if (!progMap.has(p.id)) progMap.set(p.id, p);
        }
        assignmentHistoryFilterOptions = {
          previousAssignees: mergeStaff(assignmentHistoryFilterOptions.previousAssignees, staffSimple),
          newAssignees: mergeStaff(assignmentHistoryFilterOptions.newAssignees, staffSimple),
          reassignedBy: mergeStaff(assignmentHistoryFilterOptions.reassignedBy, staffSimple),
          sources: [...sourceMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
          programmes: [...progMap.values()].sort((a, b) => a.code.localeCompare(b.code)),
        };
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

  return (
    <>
      <ShellPageChrome pageTitle="Leads" />

      <AdmissionsLeadsWorkspace
        leads={leads.rows}
        total={leads.total}
        page={leads.page}
        pageSize={leads.pageSize}
        filters={{
          search: query.search,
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
        }}
        queueCounts={queueCounts}
        queueCountsUnavailable={queueCountsUnavailable}
        queueSummarySlot={
          <Suspense
            fallback={<LeadQueueSummaryCardsSkeleton activeQueue={query.queue} />}
          >
            <LeadQueueSummaryCardsStreamed
              drillOpts={drillOpts}
              filterQuery={query}
              activeQueue={query.queue}
              searchParams={params}
              canManageLeadOps={ctx.canManageLeadOps}
            />
          </Suspense>
        }
        staffOptions={staffOptions}
        programmes={programmes}
        openOfferings={openOfferings.map((o) => ({ id: o.id, label: o.label }))}
        duplicateLeads={duplicateLeads}
        duplicateApplicants={duplicateApplicants}
        institutionId={ctx.session.user.institution_id}
        currentUserId={ctx.session.user.id}
        canManageLeads={ctx.canManageLeads}
        canManageLeadOps={ctx.canManageLeadOps}
        activeSources={activeSources}
        sourceExtrasByLeadId={sourceExtrasByLeadId}
        configured={configured}
        loadError={loadError}
        secondaryError={secondaryError}
        roleLabel={roleLabel}
        initialMode={createMode ? "create" : "list"}
        deskData={deskData}
        deskId={deskId}
        deskLoadFailed={deskLoadFailed}
        timeZone={timeZone}
        canSendStudentRecordEmail={ctx.studentCommunication.canSendStudentRecordEmail}
        canScheduleStudentRecordEmail={ctx.studentCommunication.canScheduleStudentRecordEmail}
        canWriteCustomEmailContent={ctx.studentCommunication.canWriteCustomEmailContent}
        institutionSenderLabel={institutionSenderLabel}
        whatsAppProviderConfigured={false}
        assignmentHistory={assignmentHistoryPage.rows}
        assignmentHistoryTotal={assignmentHistoryPage.total}
        assignmentHistoryPage={assignmentHistoryPage.page}
        assignmentHistoryPageSize={assignmentHistoryPage.pageSize}
        assignmentHistoryFilters={{
          search: historyQuery.search,
          reassignmentStatus: historyQuery.reassignmentStatus,
          previousAssigneeId: historyQuery.previousAssigneeId,
          newAssigneeId: historyQuery.newAssigneeId,
          reassignedById: historyQuery.reassignedById,
          historyDateFrom: historyQuery.historyDateFrom,
          historyDateTo: historyQuery.historyDateTo,
          historySource: historyQuery.historySource,
          historyProgrammeId: historyQuery.historyProgrammeId,
        }}
        assignmentHistoryFilterOptions={assignmentHistoryFilterOptions}
      />
    
    </>
  );
}

async function LeadQueueSummaryCardsStreamed({
  drillOpts,
  filterQuery,
  activeQueue,
  searchParams,
  canManageLeadOps,
}: {
  drillOpts: {
    leadIds: string[];
    suppressSource?: boolean;
    suppressStatus?: boolean;
    suppressProgramme?: boolean;
    suppressCreated?: boolean;
  } | null;
  filterQuery: ReturnType<typeof admissionsLeadsListQuerySchema.parse>;
  activeQueue?: string;
  searchParams: Record<string, string | string[] | undefined>;
  canManageLeadOps: boolean;
}) {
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

  // Counts settle independently so a KPI failure cannot wipe rows or
  // coerce into genuine zeros. Uses the exact same active filters as listLeads.
  const [countsOutcome] = await Promise.allSettled([countLeadQueues(drillOpts, filterQuery)]);
  if (countsOutcome.status === "fulfilled") {
    queueCounts = countsOutcome.value;
  } else {
    // Keep the list when only KPIs fail — never paint failed counts as real zeros.
    queueCountsUnavailable = true;
  }

  return (
    <LeadQueueSummaryCards
      queueCounts={queueCounts}
      queueCountsUnavailable={queueCountsUnavailable}
      activeQueue={activeQueue}
      searchParams={searchParams}
      canManageLeadOps={canManageLeadOps}
    />
  );
}

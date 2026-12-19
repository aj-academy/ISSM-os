import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsLeadsWorkspace } from "@/components/admissions/leads-workspace";
import { AdmissionsRoutePending } from "@/components/admissions/ui";
import type { LeadWorkspaceDeskData } from "@/components/admissions/lead-workspace-drawer";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { getServerEnv } from "@/lib/env/server";
import { isAppError } from "@/lib/errors/app-error";
import {
  commandCenterListSuppressions,
  isCommandCenterFilterEmpty,
  parseCommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import { encodeLeadDeskSortParam } from "@/lib/admissions/lead-desk-table";
import {
  admissionsAssignmentHistoryQuerySchema,
  admissionsLeadsListQuerySchema,
} from "@/lib/validation/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  listLeads,
  searchLeadDuplicates,
} from "@/server/services/admissions/leads";
import {
  getAssignmentHistoryFilterOptions,
  listAssignmentHistoryPage,
} from "@/server/services/admissions/lead-assignment";
import { loadLeadWorkspaceDeskData } from "@/server/services/admissions/lead-workspace-desk";
import { commandCenterDrillDownForParams } from "@/server/services/admissions/command-center-population";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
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
          <AdmissionsRoutePending label="Opening Lead Desk…" />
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
  const timeZone = await getInstitutionTimezone(ctx.session.user.institution_id);
  const params = await searchParams;
  const assignmentHistoryFilter =
    first(params.assignmentEventType) === "LEAD_REASSIGNED" ? "LEAD_REASSIGNED" : "ALL";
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
    // Managers default to Last 30 Days (indexed created_at window). Assignees see
    // their full portfolio — dashboard “My leads” is all-time, so a 30-day default
    // hid older assigned rows while the KPI still counted them.
    createdPreset:
      first(params.createdPreset) ??
      (ctx.canManageLeadOps ? "LAST_30_DAYS" : "ALL"),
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
    importBatchId: first(params.importBatchId),
    ids: first(params.ids),
  });
  if (!ctx.canManageLeadOps) {
    const queue = (query.queue ?? "").trim();
    // Counsellors/Officers may open HISTORY (scoped to their currently assigned leads by RLS/RPC).
    if (!queue || queue === "ALL" || queue === "UNASSIGNED" || queue === "ASSIGNED") {
      query.queue = "MY";
    }
  }
  const historyQuery = admissionsAssignmentHistoryQuerySchema.parse({
    page: first(params.page),
    pageSize: first(params.pageSize),
    search: first(params.search),
    reassignmentStatus:
      first(params.reassignmentStatus) ??
      (assignmentHistoryFilter === "LEAD_REASSIGNED" ? "REASSIGNED" : undefined),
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
  let leads: Awaited<ReturnType<typeof listLeads>> = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: query.pageSize,
    totalExact: false,
  };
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

      const focusLeadIds = query.focusLeadIds ?? [];
      if (!drillOpts && focusLeadIds.length > 0) {
        drillOpts = {
          leadIds: focusLeadIds,
          suppressCreated: true,
        };
      }

      // First open returns the shell. The client loads page 1. History, a deep-linked
      // desk, and the duplicate check still run here because the client does not.
      const openedFromDashboard = Boolean(
        first(params.createdPreset) ||
          first(params.queue) ||
          first(params.search) ||
          first(params.ids),
      );
      const deferListToClient =
        query.queue === "HISTORY" ||
        (!openedFromDashboard &&
          !deskId &&
          !draftMobile &&
          !draftEmail &&
          !drillOpts);
      const page1Promise = deferListToClient
        ? Promise.resolve(leads)
        : listLeads(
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
        // Deep-link only — client open/close uses /api/admissions/leads/desk (fast path).
        criticalJobs.push(
          loadLeadWorkspaceDeskData(deskId, {
            canManageLeadOps: ctx.canManageLeadOps,
            includeApplicationLifecycle: false,
          }),
        );
      }
      if (query.queue === "HISTORY") {
        criticalJobs.push(listAssignmentHistoryPage(historyQuery));
        criticalJobs.push(
          getAssignmentHistoryFilterOptions().catch(() => ({
            previousAssignees: [],
            newAssignees: [],
            reassignedBy: [],
            sources: [],
            programmes: [],
          })),
        );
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

      if (query.queue === "HISTORY") {
        const historyOutcome = outcomes[outcomeIndex++] as PromiseSettledResult<
          Awaited<ReturnType<typeof listAssignmentHistoryPage>>
        >;
        const optionsOutcome = outcomes[outcomeIndex++] as PromiseSettledResult<
          Awaited<ReturnType<typeof getAssignmentHistoryFilterOptions>>
        >;
        if (historyOutcome.status === "fulfilled") {
          assignmentHistoryPage = historyOutcome.value;
        } else {
          loadError = toLoadFailureMessage(
            historyOutcome.reason,
            "Reassignment history could not be loaded.",
          );
        }
        if (optionsOutcome.status === "fulfilled") {
          assignmentHistoryFilterOptions = optionsOutcome.value;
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
    importBatchId: query.importBatchId,
    ids: (query.focusLeadIds ?? []).join(","),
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
      draftMobile={draftMobile}
      draftEmail={draftEmail}
      institutionId={ctx.session.user.institution_id}
      currentUserId={ctx.session.user.id}
      canManageLeads={ctx.canManageLeads}
      canManageLeadOps={ctx.canManageLeadOps}
      canBulkImportLeads={ctx.canBulkImportLeads}
      canAssignLeads={ctx.canAssignLeads}
      canManageLeadSources={ctx.canManageLeadSources}
      canViewUnassignedLeads={ctx.canViewUnassignedLeads}
      activeSources={[]}
      sourceExtrasByLeadId={sourceExtrasByLeadId}
      configured={configured}
      loadError={loadError}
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
      assignmentHistoryFilter={assignmentHistoryFilter}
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
  );
}

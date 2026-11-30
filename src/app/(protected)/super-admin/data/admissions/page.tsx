import { Suspense } from "react";
import { IssmLoader } from "@/components/ux/issm-loader";
import { DataWorkspaceNav, type DataScopeKind } from "@/components/data-table";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import {
  PlatformDataWorkspace,
  type PlatformDataColumn,
  type PlatformDataTab,
} from "@/components/super-admin/platform-data-workspace";
import { prominentCampusName } from "@/lib/campus/view-context";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { loadSuperAdminCampusView } from "@/server/services/campuses/access";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import {
  listPlatformApplications,
  listPlatformConfirmations,
  listPlatformHandovers,
  listPlatformLeads,
  PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  type PlatformDataListResult,
} from "@/server/services/global-admin/platform-data";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

const EMPTY_LIST: PlatformDataListResult<Record<string, unknown>> = {
  items: [],
  page: 1,
  pageSize: PLATFORM_DATA_DEFAULT_PAGE_SIZE,
  total: 0,
  totalPages: 1,
};

const STATUS_FILTER = {
  filterParam: "status",
  filterOptions: [
    { value: "NEW", label: "New" },
    { value: "CONTACTED", label: "Contacted" },
    { value: "QUALIFIED", label: "Qualified" },
    { value: "CONVERTED", label: "Converted" },
    { value: "LOST", label: "Lost" },
  ],
} as const;

const LEAD_COLUMNS: PlatformDataColumn[] = [
  { key: "display_name", header: "Name", sortKey: "name", priority: "primary" },
  { key: "mobile", header: "Mobile", priority: "primary" },
  { key: "email", header: "Email" },
  { key: "source", header: "Source", priority: "secondary" },
  {
    key: "status",
    header: "Status",
    filterParam: STATUS_FILTER.filterParam,
    filterOptions: [...STATUS_FILTER.filterOptions],
    sortKey: "status",
    priority: "primary",
  },
  { key: "created_at", header: "Created", sortKey: "created_at" },
];

const APPLICATION_COLUMNS: PlatformDataColumn[] = [
  { key: "applicant", header: "Applicant", priority: "primary" },
  { key: "application_number", header: "Application ID", priority: "primary" },
  { key: "campus", header: "Campus" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [
      { value: "DRAFT", label: "Draft" },
      { value: "SUBMITTED", label: "Submitted" },
      { value: "UNDER_REVIEW", label: "Under review" },
      { value: "OFFERED", label: "Offered" },
      { value: "REJECTED", label: "Rejected" },
      { value: "WITHDRAWN", label: "Withdrawn" },
    ],
    sortKey: "status",
    priority: "primary",
  },
  { key: "channel", header: "Channel" },
  { key: "submitted_at", header: "Submitted", sortKey: "submitted_at" },
];

const CONFIRMATION_COLUMNS: PlatformDataColumn[] = [
  { key: "student", header: "Student", priority: "primary" },
  { key: "application", header: "Application", priority: "primary" },
  { key: "campus", header: "Campus" },
  { key: "programme", header: "Programme" },
  { key: "confirmed_at", header: "Confirmed On", sortKey: "confirmed_at", priority: "primary" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [
      { value: "CONFIRMED", label: "Confirmed" },
      { value: "CANCELLED", label: "Cancelled" },
    ],
    sortKey: "status",
  },
];

const HANDOVER_COLUMNS: PlatformDataColumn[] = [
  { key: "student", header: "Student", priority: "primary" },
  { key: "programme", header: "Programme", priority: "primary" },
  { key: "campus", header: "Campus" },
  { key: "academic_status", header: "Academic Status" },
  {
    key: "handover_status",
    header: "Handover Status",
    filterParam: "status",
    filterOptions: [
      { value: "PENDING", label: "Pending" },
      { value: "COMPLETED", label: "Completed" },
      { value: "FAILED", label: "Failed" },
      { value: "NEEDS_REVIEW", label: "Needs review" },
      { value: "NEEDS_RETRY", label: "Needs retry" },
    ],
    sortKey: "status",
    priority: "primary",
  },
  { key: "completed_at", header: "Date", sortKey: "completed_at" },
];

export default async function GlobalSuperAdminAdmissionsDataPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  const campusView = await loadSuperAdminCampusView();
  const campusName = campusView?.selected
    ? prominentCampusName(campusView.selected) ?? campusView.selected.name
    : "Selected campus";
  const params = await searchParams;
  const dataset =
    first(params.dataset) ?? first(params.tab) ?? "leads";
  const q = first(params.q)?.trim() || undefined;
  const status = first(params.status);
  const sort = first(params.sort);
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);
  const pageSize = Math.min(
    100,
    Math.max(1, Number(first(params.pageSize) ?? String(PLATFORM_DATA_DEFAULT_PAGE_SIZE)) || PLATFORM_DATA_DEFAULT_PAGE_SIZE),
  );

  const tabs: PlatformDataTab[] = [
    {
      key: "leads",
      label: "Leads",
      scopeKind: "institution",
      scopeLabel: "Institution-wide",
    },
    { key: "applications", label: "Applications", scopeKind: "campus", scopeLabel: campusName },
    {
      key: "confirmations",
      label: "Confirmations",
      scopeKind: "campus",
      scopeLabel: campusName,
    },
    { key: "handovers", label: "Handovers", scopeKind: "campus", scopeLabel: campusName },
  ];

  let listResult = EMPTY_LIST;
  let columns = LEAD_COLUMNS;
  let loadError: string | undefined;
  let scopeKind: DataScopeKind = "institution";
  let emptyMessage = "No leads found.";

  const activeKey = tabs.some((item) => item.key === dataset) ? dataset : "leads";

  try {
    if (activeKey === "applications") {
      listResult = await listPlatformApplications({ q, status, sort, page, pageSize });
      columns = APPLICATION_COLUMNS;
      scopeKind = "campus";
      emptyMessage = `No applications found for ${campusName}.`;
    } else if (activeKey === "confirmations" || activeKey === "admissions") {
      listResult = await listPlatformConfirmations({ q, status, sort, page, pageSize });
      columns = CONFIRMATION_COLUMNS;
      scopeKind = "campus";
      emptyMessage = `No confirmations found for ${campusName}.`;
    } else if (activeKey === "handovers") {
      listResult = await listPlatformHandovers({ q, status, sort, page, pageSize });
      columns = HANDOVER_COLUMNS;
      scopeKind = "campus";
      emptyMessage = `No handovers found for ${campusName}.`;
    } else {
      listResult = await listPlatformLeads({ q, status, sort, page, pageSize });
      columns = LEAD_COLUMNS;
      scopeKind = "institution";
      emptyMessage = "No leads found.";
    }
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Admissions data could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Admissions Data"
      sidebarCurrent="data-admissions"
    >
      <div className="mb-4">
        <DataWorkspaceNav />
      </div>
      <Suspense fallback={<IssmLoader variant="section" label="Loading Admissions…" className="min-h-[28rem]" />}>
        <PlatformDataWorkspace
          tabs={tabs}
          columns={columns}
          listResult={listResult}
          loadError={loadError}
          timeZone={timeZone}
          scopeKind={scopeKind}
          scopeLabel={scopeKind === "institution" ? "Institution-wide" : campusName}
          emptyMessage={emptyMessage}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}

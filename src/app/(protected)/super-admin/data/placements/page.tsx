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
  listPlatformCandidates,
  listPlatformCompanies,
  listPlatformDrives,
  listPlatformOffers,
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

const COMPANY_COLUMNS: PlatformDataColumn[] = [
  { key: "name", header: "Company", sortKey: "name", priority: "primary" },
  { key: "industry", header: "Industry", priority: "primary" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [
      { value: "ACTIVE", label: "Active" },
      { value: "INACTIVE", label: "Inactive" },
    ],
    sortKey: "status",
    priority: "primary",
  },
  { key: "created_at", header: "Created", sortKey: "created_at" },
];

const DRIVE_COLUMNS: PlatformDataColumn[] = [
  { key: "drive_code", header: "Drive code", priority: "primary" },
  { key: "company", header: "Company", priority: "primary" },
  { key: "job_role", header: "Role" },
  { key: "title", header: "Drive", sortKey: "title", priority: "primary" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [
      { value: "DRAFT", label: "Draft" },
      { value: "OPEN", label: "Open" },
      { value: "CLOSED", label: "Closed" },
      { value: "CANCELLED", label: "Cancelled" },
    ],
    sortKey: "status",
  },
  { key: "registration_deadline", header: "Registration closes" },
];

const CANDIDATE_COLUMNS: PlatformDataColumn[] = [
  { key: "student", header: "Student", priority: "primary" },
  { key: "register_number", header: "Register no.", priority: "primary" },
  { key: "drive_code", header: "Drive" },
  {
    key: "status",
    header: "Registration",
    filterParam: "status",
    filterOptions: [
      { value: "REGISTERED", label: "Registered" },
      { value: "SHORTLISTED", label: "Shortlisted" },
      { value: "REJECTED", label: "Rejected" },
      { value: "WITHDRAWN", label: "Withdrawn" },
    ],
    sortKey: "status",
    priority: "primary",
  },
  { key: "created_at", header: "Registered", sortKey: "created_at" },
];

const OFFER_COLUMNS: PlatformDataColumn[] = [
  { key: "student", header: "Student", priority: "primary" },
  { key: "company", header: "Company", priority: "primary" },
  { key: "offered_role", header: "Role" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [
      { value: "OFFERED", label: "Offered" },
      { value: "ACCEPTED", label: "Accepted" },
      { value: "DECLINED", label: "Declined" },
      { value: "JOINED", label: "Joined" },
      { value: "WITHDRAWN", label: "Withdrawn" },
    ],
    sortKey: "status",
    priority: "primary",
  },
  { key: "offer_date", header: "Offer date", sortKey: "offer_date" },
];

export default async function GlobalSuperAdminPlacementsDataPage({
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
  const dataset = first(params.dataset) ?? first(params.tab) ?? "registrations";
  const q = first(params.q)?.trim() || undefined;
  const status = first(params.status);
  const sort = first(params.sort);
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);
  const pageSize = Math.min(
    100,
    Math.max(
      1,
      Number(first(params.pageSize) ?? String(PLATFORM_DATA_DEFAULT_PAGE_SIZE)) ||
        PLATFORM_DATA_DEFAULT_PAGE_SIZE,
    ),
  );

  // Candidates and registrations are the same placement_registrations rows — one category only.
  const tabs: PlatformDataTab[] = [
    { key: "registrations", label: "Registrations", scopeKind: "campus", scopeLabel: campusName },
    { key: "offers", label: "Offers", scopeKind: "campus", scopeLabel: campusName },
    {
      key: "companies",
      label: "Companies",
      scopeKind: "institution",
      scopeLabel: "Institution-wide",
    },
    {
      key: "drives",
      label: "Drives",
      scopeKind: "institution",
      scopeLabel: "Institution-wide",
    },
  ];

  let listResult = EMPTY_LIST;
  let columns = CANDIDATE_COLUMNS;
  let loadError: string | undefined;
  let scopeKind: DataScopeKind = "campus";
  let emptyMessage = `No placement registrations found for ${campusName}.`;

  const activeKey = tabs.some((item) => item.key === dataset)
    ? dataset
    : dataset === "outcomes" || dataset === "candidates"
      ? dataset === "outcomes"
        ? "offers"
        : "registrations"
      : "registrations";

  try {
    if (activeKey === "companies") {
      listResult = await listPlatformCompanies({ q, status, sort, page, pageSize });
      columns = COMPANY_COLUMNS;
      scopeKind = "institution";
      emptyMessage = "No placement companies found.";
    } else if (activeKey === "drives") {
      listResult = await listPlatformDrives({ q, status, sort, page, pageSize });
      columns = DRIVE_COLUMNS;
      scopeKind = "institution";
      emptyMessage = "No placement drives found.";
    } else if (activeKey === "offers") {
      listResult = await listPlatformOffers({ q, status, sort, page, pageSize });
      columns = OFFER_COLUMNS;
      scopeKind = "campus";
      emptyMessage = `No placement offers found for ${campusName}.`;
    } else {
      listResult = await listPlatformCandidates({ q, status, sort, page, pageSize });
      columns = CANDIDATE_COLUMNS;
      scopeKind = "campus";
      emptyMessage = `No placement registrations found for ${campusName}.`;
    }
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Placement data could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Placements Data"
      sidebarCurrent="data-placements"
    >
      <div className="mb-4">
        <DataWorkspaceNav />
      </div>
      <Suspense fallback={<IssmLoader variant="section" label="Loading Placements…" className="min-h-[28rem]" />}>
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

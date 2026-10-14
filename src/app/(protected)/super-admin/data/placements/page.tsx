import { Suspense } from "react";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import {
  PlatformDataWorkspace,
  platformDataFormatWhen,
  type PlatformDataColumn,
} from "@/components/super-admin/platform-data-workspace";
import { MetricCard } from "@/components/dashboard/metric-card";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  getPlatformPlacementOutcomes,
  listPlatformCandidates,
  listPlatformCompanies,
  listPlatformDrives,
  type PlatformDataListResult,
} from "@/server/services/global-admin/platform-data";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TABS = [
  { key: "companies", label: "Companies" },
  { key: "drives", label: "Drives" },
  { key: "candidates", label: "Candidates" },
  { key: "outcomes", label: "Outcomes" },
] as const;

function first(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0];
  return value;
}

const EMPTY_LIST: PlatformDataListResult<Record<string, unknown>> = {
  items: [],
  page: 1,
  pageSize: 20,
  total: 0,
  totalPages: 1,
};

const COMPANY_COLUMNS: PlatformDataColumn[] = [
  { key: "name", header: "Company" },
  { key: "industry", header: "Industry" },
  { key: "status", header: "Status" },
  {
    key: "created_at",
    header: "Created",
    render: (row) => platformDataFormatWhen(row.created_at),
  },
];

const DRIVE_COLUMNS: PlatformDataColumn[] = [
  { key: "drive_code", header: "Drive code" },
  { key: "company", header: "Company" },
  { key: "job_role", header: "Role" },
  { key: "title", header: "Drive" },
  { key: "status", header: "Status" },
  {
    key: "registration_deadline",
    header: "Registration closes",
    render: (row) => platformDataFormatWhen(row.registration_deadline),
  },
];

const CANDIDATE_COLUMNS: PlatformDataColumn[] = [
  { key: "student", header: "Student" },
  { key: "register_number", header: "Register no." },
  { key: "drive_code", header: "Drive" },
  { key: "status", header: "Registration" },
  {
    key: "created_at",
    header: "Registered",
    render: (row) => platformDataFormatWhen(row.created_at),
  },
];

const OFFER_COLUMNS: PlatformDataColumn[] = [
  { key: "student", header: "Student" },
  { key: "company", header: "Company" },
  { key: "offered_role", header: "Role" },
  { key: "status", header: "Status" },
  {
    key: "offer_date",
    header: "Offer date",
    render: (row) => platformDataFormatWhen(row.offer_date),
  },
];

export default async function GlobalSuperAdminPlacementsDataPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const params = await searchParams;
  const tab = first(params.tab) ?? "companies";
  const q = first(params.q)?.trim() || undefined;
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);

  let listResult = EMPTY_LIST;
  let columns = COMPANY_COLUMNS;
  let loadError: string | undefined;
  let staticPanels:
    | Parameters<typeof PlatformDataWorkspace>[0]["staticPanels"]
    | undefined;
  let outcomeSummary:
    | { totalOffers: number; acceptedOffers: number; joinedOffers: number }
    | undefined;

  try {
    if (tab === "drives") {
      listResult = await listPlatformDrives({ q, page, pageSize: 20 });
      columns = DRIVE_COLUMNS;
    } else if (tab === "candidates") {
      listResult = await listPlatformCandidates({ q, page, pageSize: 20 });
      columns = CANDIDATE_COLUMNS;
    } else if (tab === "outcomes") {
      const outcomes = await getPlatformPlacementOutcomes();
      outcomeSummary = outcomes.summary;
      staticPanels = {
        outcomes: {
          sections: [
            {
              title: "Offers",
              columns: OFFER_COLUMNS,
              rows: outcomes.offers,
              emptyMessage: "No placement offers recorded.",
            },
          ],
        },
      };
      listResult = EMPTY_LIST;
    } else {
      listResult = await listPlatformCompanies({ q, page, pageSize: 20 });
      columns = COMPANY_COLUMNS;
    }
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Placement data could not be loaded.";
  }

  const activeTab = TABS.some((item) => item.key === tab) ? tab : "companies";

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Placements Data"
      sidebarCurrent="data-placements"
      description="Companies and drives are shared. Registrations and offers follow the selected campus."
    >
      {activeTab === "outcomes" && outcomeSummary && !loadError ? (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <MetricCard compact label="Total offers" value={outcomeSummary.totalOffers} />
          <MetricCard compact label="Accepted offers" value={outcomeSummary.acceptedOffers} />
          <MetricCard compact label="Joined" value={outcomeSummary.joinedOffers} />
        </div>
      ) : null}
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <PlatformDataWorkspace
          tabs={[...TABS]}
          columns={columns}
          listResult={listResult}
          loadError={loadError}
          staticPanels={staticPanels}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}

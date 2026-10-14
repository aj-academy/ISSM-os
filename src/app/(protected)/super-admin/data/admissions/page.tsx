import { Suspense } from "react";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import {
  PlatformDataWorkspace,
  platformDataFormatWhen,
  type PlatformDataColumn,
} from "@/components/super-admin/platform-data-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  listPlatformAdmissionsStaff,
  listPlatformApplications,
  listPlatformConfirmations,
  listPlatformLeadSources,
  listPlatformLeads,
  type PlatformDataListResult,
} from "@/server/services/global-admin/platform-data";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TABS = [
  { key: "leads", label: "Leads" },
  { key: "applications", label: "Applications" },
  { key: "admissions", label: "Admissions" },
  { key: "staff-sources", label: "Staff / Sources" },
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

const LEAD_COLUMNS: PlatformDataColumn[] = [
  { key: "lead_number", header: "Lead ID" },
  { key: "display_name", header: "Name" },
  { key: "mobile", header: "Mobile" },
  { key: "email", header: "Email" },
  { key: "source", header: "Primary source" },
  { key: "status", header: "Status" },
  {
    key: "created_at",
    header: "Created",
    render: (row) => platformDataFormatWhen(row.created_at),
  },
];

const APPLICATION_COLUMNS: PlatformDataColumn[] = [
  { key: "application_number", header: "Application" },
  { key: "status", header: "Status" },
  { key: "channel", header: "Channel" },
  {
    key: "submitted_at",
    header: "Submitted",
    render: (row) => platformDataFormatWhen(row.submitted_at),
  },
  {
    key: "created_at",
    header: "Created",
    render: (row) => platformDataFormatWhen(row.created_at),
  },
];

const CONFIRMATION_COLUMNS: PlatformDataColumn[] = [
  { key: "admission_number", header: "Admission no." },
  { key: "student", header: "Student" },
  { key: "programme", header: "Programme" },
  { key: "status", header: "Status" },
  {
    key: "confirmed_at",
    header: "Confirmed",
    render: (row) => platformDataFormatWhen(row.confirmed_at),
  },
];

const STAFF_COLUMNS: PlatformDataColumn[] = [
  { key: "full_name", header: "Name" },
  { key: "email", header: "Email" },
  { key: "role", header: "Role" },
  { key: "status", header: "Status" },
  {
    key: "created_at",
    header: "Added",
    render: (row) => platformDataFormatWhen(row.created_at),
  },
];

const SOURCE_COLUMNS: PlatformDataColumn[] = [
  { key: "name", header: "Source" },
  { key: "source", header: "Code" },
  { key: "status", header: "Status" },
];

export default async function GlobalSuperAdminAdmissionsDataPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const params = await searchParams;
  const tab = first(params.tab) ?? "leads";
  const q = first(params.q)?.trim() || undefined;
  const status = first(params.status);
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);

  let listResult = EMPTY_LIST;
  let columns = LEAD_COLUMNS;
  let loadError: string | undefined;
  let staticPanels:
    | Parameters<typeof PlatformDataWorkspace>[0]["staticPanels"]
    | undefined;

  try {
    if (tab === "applications") {
      listResult = await listPlatformApplications({ q, page, pageSize: 20 });
      columns = APPLICATION_COLUMNS;
    } else if (tab === "admissions") {
      listResult = await listPlatformConfirmations({ q, status, page, pageSize: 20 });
      columns = CONFIRMATION_COLUMNS;
    } else if (tab === "staff-sources") {
      const [staff, sources] = await Promise.all([
        listPlatformAdmissionsStaff({ q, page, pageSize: 20 }),
        listPlatformLeadSources({ q, page: 1, pageSize: 50 }),
      ]);
      listResult = staff;
      columns = STAFF_COLUMNS;
      staticPanels = {
        "staff-sources": {
          sections: [
            {
              title: "Admissions staff",
              columns: STAFF_COLUMNS,
              rows: staff.items,
              emptyMessage: "No admissions staff records found.",
            },
            {
              title: "Lead sources",
              columns: SOURCE_COLUMNS,
              rows: sources.items,
              emptyMessage: "No lead sources recorded.",
            },
          ],
        },
      };
    } else {
      listResult = await listPlatformLeads({ q, page, pageSize: 20 });
      columns = LEAD_COLUMNS;
    }
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Admissions data could not be loaded.";
  }

  const activeTab = TABS.some((item) => item.key === tab) ? tab : "leads";

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Admissions Data"
      sidebarCurrent="data-admissions"
      description="Leads are shared across campuses. Applications and confirmations follow the selected campus."
    >
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <PlatformDataWorkspace
          tabs={[...TABS]}
          columns={columns}
          listResult={listResult}
          loadError={loadError}
          staticPanels={staticPanels}
          statusOptions={
            activeTab === "leads"
              ? [
                  { value: "NEW", label: "New" },
                  { value: "CONTACTED", label: "Contacted" },
                  { value: "QUALIFIED", label: "Qualified" },
                ]
              : undefined
          }
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}

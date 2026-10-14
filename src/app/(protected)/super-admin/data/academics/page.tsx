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
  getPlatformAcademicPerformance,
  getPlatformAcademicStructure,
  listPlatformFaculty,
  listPlatformStudents,
  type PlatformDataListResult,
} from "@/server/services/global-admin/platform-data";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TABS = [
  { key: "students", label: "Students" },
  { key: "faculty", label: "Faculty" },
  { key: "structure", label: "Academic Structure" },
  { key: "performance", label: "Performance" },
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

const STUDENT_COLUMNS: PlatformDataColumn[] = [
  { key: "register_number", header: "Register no." },
  { key: "full_name", header: "Name" },
  { key: "status", header: "Status" },
  {
    key: "created_at",
    header: "Created",
    render: (row) => platformDataFormatWhen(row.created_at),
  },
];

const FACULTY_COLUMNS: PlatformDataColumn[] = [
  { key: "employee_id", header: "Employee ID" },
  { key: "full_name", header: "Name" },
  { key: "status", header: "Status" },
  {
    key: "created_at",
    header: "Created",
    render: (row) => platformDataFormatWhen(row.created_at),
  },
];

const PROGRAMME_COLUMNS: PlatformDataColumn[] = [
  { key: "code", header: "Code" },
  { key: "name", header: "Programme" },
  { key: "status", header: "Status" },
];

const BATCH_COLUMNS: PlatformDataColumn[] = [
  { key: "code", header: "Code" },
  { key: "name", header: "Batch" },
  { key: "status", header: "Status" },
];

const SECTION_COLUMNS: PlatformDataColumn[] = [
  { key: "code", header: "Code" },
  { key: "name", header: "Section" },
  { key: "status", header: "Status" },
];

const ASSESSMENT_COLUMNS: PlatformDataColumn[] = [
  { key: "title", header: "Assessment" },
  { key: "status", header: "Status" },
  {
    key: "created_at",
    header: "Created",
    render: (row) => platformDataFormatWhen(row.created_at),
  },
];

export default async function GlobalSuperAdminAcademicsDataPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const params = await searchParams;
  const tab = first(params.tab) ?? "students";
  const q = first(params.q)?.trim() || undefined;
  const page = Math.max(1, Number(first(params.page) ?? "1") || 1);

  let listResult = EMPTY_LIST;
  let columns = STUDENT_COLUMNS;
  let loadError: string | undefined;
  let staticPanels:
    | Parameters<typeof PlatformDataWorkspace>[0]["staticPanels"]
    | undefined;
  let publishedMarks: number | undefined;
  let attendanceSessions: number | undefined;

  try {
    if (tab === "faculty") {
      listResult = await listPlatformFaculty({ q, page, pageSize: 20 });
      columns = FACULTY_COLUMNS;
    } else if (tab === "structure") {
      const structure = await getPlatformAcademicStructure();
      staticPanels = {
        structure: {
          sections: [
            {
              title: "Programmes · All campuses",
              columns: PROGRAMME_COLUMNS,
              rows: structure.programmes,
            },
            {
              title: "Batches · Selected campus",
              columns: BATCH_COLUMNS,
              rows: structure.batches,
            },
            {
              title: "Sections · Selected campus",
              columns: SECTION_COLUMNS,
              rows: structure.sections,
            },
          ],
        },
      };
    } else if (tab === "performance") {
      const performance = await getPlatformAcademicPerformance();
      publishedMarks = performance.publishedMarks;
      attendanceSessions = performance.attendanceSessions;
      staticPanels = {
        performance: {
          sections: [
            {
              title: "Recent assessments · Selected campus",
              columns: ASSESSMENT_COLUMNS,
              rows: performance.assessments,
            },
          ],
        },
      };
      listResult = {
        items: [],
        page: 1,
        pageSize: 20,
        total: 0,
        totalPages: 1,
      };
    } else {
      listResult = await listPlatformStudents({ q, page, pageSize: 20 });
      columns = STUDENT_COLUMNS;
    }
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Academics data could not be loaded.";
  }

  const activeTab = TABS.some((item) => item.key === tab) ? tab : "students";

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Academics Data"
      sidebarCurrent="data-academics"
      description="Students, faculty, batches, sections, assessments, and attendance follow the selected campus. Programmes stay shared."
    >
      {activeTab === "performance" && !loadError && publishedMarks != null ? (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <MetricCard compact label="Assessments with published results" value={publishedMarks} />
          <MetricCard compact label="Attendance sessions" value={attendanceSessions ?? 0} />
        </div>
      ) : null}
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <PlatformDataWorkspace
          tabs={[...TABS]}
          columns={columns}
          listResult={listResult}
          loadError={loadError}
          staticPanels={staticPanels}
          statusOptions={
            activeTab === "students" || activeTab === "faculty"
              ? [
                  { value: "ACTIVE", label: "Active" },
                  { value: "INACTIVE", label: "Inactive" },
                ]
              : undefined
          }
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}

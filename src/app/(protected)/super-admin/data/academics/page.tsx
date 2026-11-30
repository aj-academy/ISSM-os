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
  getPlatformAcademicStructure,
  listPlatformAssessments,
  listPlatformAttendance,
  listPlatformBatches,
  listPlatformEnrolments,
  listPlatformFaculty,
  listPlatformProgrammes,
  listPlatformSections,
  listPlatformStudents,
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

const ACTIVE_STATUS = [
  { value: "ACTIVE", label: "Active" },
  { value: "INACTIVE", label: "Inactive" },
] as const;

const STUDENT_COLUMNS: PlatformDataColumn[] = [
  { key: "full_name", header: "Student", sortKey: "name", priority: "primary" },
  { key: "register_number", header: "ID / Code", priority: "primary" },
  { key: "campus", header: "Campus" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [...ACTIVE_STATUS],
    sortKey: "status",
    priority: "primary",
  },
  { key: "created_at", header: "Created", sortKey: "created_at" },
];

const FACULTY_COLUMNS: PlatformDataColumn[] = [
  { key: "full_name", header: "Faculty", sortKey: "name", priority: "primary" },
  { key: "email", header: "Email", priority: "primary" },
  { key: "department", header: "Department" },
  { key: "campus", header: "Campus" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [...ACTIVE_STATUS],
    sortKey: "status",
    priority: "primary",
  },
];

const BATCH_COLUMNS: PlatformDataColumn[] = [
  { key: "name", header: "Batch", sortKey: "name", priority: "primary" },
  { key: "code", header: "Code", sortKey: "code", priority: "primary" },
  { key: "programme", header: "Programme" },
  { key: "campus", header: "Campus" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [...ACTIVE_STATUS],
    sortKey: "status",
    priority: "primary",
  },
];

const SECTION_COLUMNS: PlatformDataColumn[] = [
  { key: "name", header: "Section", sortKey: "name", priority: "primary" },
  { key: "code", header: "Code", sortKey: "code" },
  { key: "batch", header: "Batch", priority: "primary" },
  { key: "campus", header: "Campus" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [...ACTIVE_STATUS],
    sortKey: "status",
    priority: "primary",
  },
];

const ENROLMENT_COLUMNS: PlatformDataColumn[] = [
  { key: "student", header: "Student", priority: "primary" },
  { key: "programme", header: "Programme", priority: "primary" },
  { key: "batch", header: "Batch" },
  { key: "semester", header: "Semester" },
  { key: "section", header: "Section" },
  { key: "campus", header: "Campus" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [...ACTIVE_STATUS],
    sortKey: "status",
    priority: "primary",
  },
];

const ATTENDANCE_COLUMNS: PlatformDataColumn[] = [
  { key: "attendance_date", header: "Date", sortKey: "attendance_date", priority: "primary" },
  { key: "section", header: "Section", priority: "primary" },
  { key: "subject", header: "Subject" },
  { key: "mode", header: "Mode" },
  { key: "campus", header: "Campus" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [
      { value: "DRAFT", label: "Draft" },
      { value: "SUBMITTED", label: "Submitted" },
      { value: "LOCKED", label: "Locked" },
    ],
    sortKey: "status",
    priority: "primary",
  },
];

const ASSESSMENT_COLUMNS: PlatformDataColumn[] = [
  { key: "title", header: "Assessment", sortKey: "title", priority: "primary" },
  { key: "subject", header: "Subject", priority: "primary" },
  { key: "section", header: "Section" },
  { key: "campus", header: "Campus" },
  { key: "assessment_type", header: "Type" },
  { key: "created_at", header: "Date", sortKey: "created_at" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [
      { value: "DRAFT", label: "Draft" },
      { value: "SCHEDULED", label: "Scheduled" },
      { value: "CLOSED", label: "Closed" },
      { value: "CANCELLED", label: "Cancelled" },
    ],
    sortKey: "status",
    priority: "primary",
  },
];

const PROGRAMME_COLUMNS: PlatformDataColumn[] = [
  { key: "code", header: "Code", sortKey: "code", priority: "primary" },
  { key: "name", header: "Programme", sortKey: "name", priority: "primary" },
  {
    key: "status",
    header: "Status",
    filterParam: "status",
    filterOptions: [...ACTIVE_STATUS],
    sortKey: "status",
    priority: "primary",
  },
];

const YEAR_COLUMNS: PlatformDataColumn[] = [
  { key: "code", header: "Code" },
  { key: "name", header: "Academic year" },
  { key: "status", header: "Status" },
];

const SEMESTER_COLUMNS: PlatformDataColumn[] = [
  { key: "name", header: "Semester" },
  { key: "sequence_no", header: "Sequence" },
  { key: "status", header: "Status" },
];

const SUBJECT_COLUMNS: PlatformDataColumn[] = [
  { key: "code", header: "Code" },
  { key: "name", header: "Subject" },
  { key: "status", header: "Status" },
];

const SPECIALIZATION_COLUMNS: PlatformDataColumn[] = [
  { key: "code", header: "Code" },
  { key: "name", header: "Specialization" },
  { key: "status", header: "Status" },
];

export default async function GlobalSuperAdminAcademicsDataPage({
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
  const dataset = first(params.dataset) ?? first(params.tab) ?? "students";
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

  const tabs: PlatformDataTab[] = [
    { key: "students", label: "Students", scopeKind: "campus", scopeLabel: campusName },
    { key: "faculty", label: "Faculty", scopeKind: "campus", scopeLabel: campusName },
    { key: "batches", label: "Batches", scopeKind: "campus", scopeLabel: campusName },
    { key: "sections", label: "Sections", scopeKind: "campus", scopeLabel: campusName },
    { key: "enrolments", label: "Enrolments", scopeKind: "campus", scopeLabel: campusName },
    { key: "attendance", label: "Attendance", scopeKind: "campus", scopeLabel: campusName },
    { key: "assessments", label: "Assessments", scopeKind: "campus", scopeLabel: campusName },
    {
      key: "masters",
      label: "Shared Masters",
      scopeKind: "institution",
      scopeLabel: "Institution-wide",
    },
  ];

  let listResult = EMPTY_LIST;
  let columns = STUDENT_COLUMNS;
  let loadError: string | undefined;
  let scopeKind: DataScopeKind = "campus";
  let emptyMessage = `No students found for ${campusName}.`;
  let staticPanels:
    | Parameters<typeof PlatformDataWorkspace>[0]["staticPanels"]
    | undefined;

  const activeKey = tabs.some((item) => item.key === dataset)
    ? dataset
    : dataset === "structure" || dataset === "performance"
      ? "masters"
      : "students";

  try {
    if (activeKey === "faculty") {
      listResult = await listPlatformFaculty({ q, status, sort, page, pageSize });
      columns = FACULTY_COLUMNS;
      emptyMessage = `No faculty found for ${campusName}.`;
    } else if (activeKey === "batches") {
      listResult = await listPlatformBatches({ q, status, sort, page, pageSize });
      columns = BATCH_COLUMNS;
      emptyMessage = `No batches found for ${campusName}.`;
    } else if (activeKey === "sections") {
      listResult = await listPlatformSections({ q, status, sort, page, pageSize });
      columns = SECTION_COLUMNS;
      emptyMessage = `No sections found for ${campusName}.`;
    } else if (activeKey === "enrolments") {
      listResult = await listPlatformEnrolments({ q, status, sort, page, pageSize });
      columns = ENROLMENT_COLUMNS;
      emptyMessage = `No enrolments found for ${campusName}.`;
    } else if (activeKey === "attendance") {
      listResult = await listPlatformAttendance({ q, status, sort, page, pageSize });
      columns = ATTENDANCE_COLUMNS;
      emptyMessage = `No attendance sessions found for ${campusName}.`;
    } else if (activeKey === "assessments") {
      listResult = await listPlatformAssessments({ q, status, sort, page, pageSize });
      columns = ASSESSMENT_COLUMNS;
      emptyMessage = `No assessments found for ${campusName}.`;
    } else if (activeKey === "masters") {
      const [programmes, structure] = await Promise.all([
        listPlatformProgrammes({ q, status, sort, page, pageSize }),
        getPlatformAcademicStructure(),
      ]);
      listResult = programmes;
      columns = PROGRAMME_COLUMNS;
      scopeKind = "institution";
      emptyMessage = "No programmes found.";
      staticPanels = {
        masters: {
          sections: [
            {
              title: "Programmes",
              columns: PROGRAMME_COLUMNS,
              rows: programmes.items,
              emptyMessage: "No programmes found.",
              scopeKind: "institution",
              scopeLabel: "Institution-wide",
            },
            {
              title: "Academic years",
              columns: YEAR_COLUMNS,
              rows: structure.academicYears,
              emptyMessage: "No academic years found.",
              scopeKind: "institution",
              scopeLabel: "Institution-wide",
            },
            {
              title: "Semesters",
              columns: SEMESTER_COLUMNS,
              rows: structure.semesters,
              emptyMessage: "No semesters found.",
              scopeKind: "institution",
              scopeLabel: "Institution-wide",
            },
            {
              title: "Subjects",
              columns: SUBJECT_COLUMNS,
              rows: structure.subjects,
              emptyMessage: "No subjects found.",
              scopeKind: "institution",
              scopeLabel: "Institution-wide",
            },
            {
              title: "Specializations",
              columns: SPECIALIZATION_COLUMNS,
              rows: structure.specializations,
              emptyMessage: "No specializations found.",
              scopeKind: "institution",
              scopeLabel: "Institution-wide",
            },
          ],
        },
      };
    } else {
      listResult = await listPlatformStudents({ q, status, sort, page, pageSize });
      columns = STUDENT_COLUMNS;
      emptyMessage = `No students found for ${campusName}.`;
    }
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Academics data could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Academics Data"
      sidebarCurrent="data-academics"
    >
      <div className="mb-4">
        <DataWorkspaceNav />
      </div>
      <Suspense fallback={<IssmLoader variant="section" label="Loading Academic Setup…" className="min-h-[28rem]" />}>
        <PlatformDataWorkspace
          tabs={tabs}
          columns={columns}
          listResult={listResult}
          loadError={loadError}
          timeZone={timeZone}
          staticPanels={staticPanels}
          scopeKind={scopeKind}
          scopeLabel={scopeKind === "institution" ? "Institution-wide" : campusName}
          emptyMessage={emptyMessage}
        />
      </Suspense>
    </GlobalSuperAdminPageShell>
  );
}

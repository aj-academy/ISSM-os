import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser, type SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { hasAnyRole } from "@/types/roles";

export type AcademicReportCategoryKey =
  | "students"
  | "faculty"
  | "attendance"
  | "assessments"
  | "marks"
  | "timetable"
  | "documents"
  | "houses-mentors";

export type AcademicReportsRoleScope = "ADMIN" | "COORDINATOR";

export type AcademicReportCategorySummary = {
  key: AcademicReportCategoryKey;
  title: string;
  description: string;
  count: number | null;
  status: "AVAILABLE" | "PARTIAL" | "UNAVAILABLE";
  statusNote: string | null;
  detailHref: string;
  detailLabel: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  supportsExport: boolean;
};

export type AcademicReportsFilterOptions = {
  campusName: string | null;
  campusId: string | null;
  programmes: Array<{ id: string; label: string }>;
  academicYears: Array<{ id: string; label: string }>;
  batches: Array<{ id: string; label: string; programmeId: string; academicYearId: string | null }>;
  semesters: Array<{ id: string; label: string; programmeId: string }>;
  sections: Array<{
    id: string;
    label: string;
    batchId: string;
    semesterId: string;
    academicYearId: string | null;
    programmeId?: string;
  }>;
};

export type AcademicReportsHubData = {
  roleScope: AcademicReportsRoleScope;
  configured: boolean;
  loadError?: string;
  filters: AcademicReportsFilterOptions;
  categories: AcademicReportCategorySummary[];
};

export type AcademicReportExportFilters = {
  programmeId?: string;
  academicYearId?: string;
  batchId?: string;
  semesterId?: string;
  sectionId?: string;
  dateFrom?: string;
  dateTo?: string;
};

export type AcademicReportExportResult = {
  category: AcademicReportCategoryKey;
  title: string;
  filenameBase: string;
  columns: string[];
  rows: Array<Array<string | number | null>>;
};

function assertReportsAccess(
  session: SessionUser,
  roleScope?: AcademicReportsRoleScope,
): AcademicReportsRoleScope {
  const isAdmin = hasAnyRole(session.roles, [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
  ]);
  const isCoordinator = hasAnyRole(session.roles, ["FACULTY_COORDINATOR"]);
  if (roleScope === "ADMIN") {
    if (!isAdmin) throw new AppError("FORBIDDEN", "Only Academics Admin can access Admin reports.");
    return "ADMIN";
  }
  if (roleScope === "COORDINATOR") {
    if (!isCoordinator && !isAdmin) {
      throw new AppError("FORBIDDEN", "Only authorized Coordinators can access Coordinator reports.");
    }
    return isCoordinator && !isAdmin ? "COORDINATOR" : "COORDINATOR";
  }
  if (isAdmin) return "ADMIN";
  if (isCoordinator) return "COORDINATOR";
  throw new AppError("FORBIDDEN", "You do not have permission to access Academic Reports.");
}

async function resolveOptionalCampusId(session: SessionUser): Promise<string | null> {
  if (session.activeCampusIds?.length === 1) {
    return session.activeCampusIds[0] ?? null;
  }
  try {
    return await resolveActorCampusIdForSession(session);
  } catch {
    return null;
  }
}

async function safeCount(
  query: PromiseLike<{ count: number | null; error: { code?: string; message?: string } | null }>,
): Promise<{ count: number | null; missingTable: boolean }> {
  try {
    const res = await query;
    if (res.error) {
      const missingTable =
        res.error.code === "PGRST205" ||
        res.error.code === "42P01" ||
        /schema cache|does not exist/i.test(res.error.message ?? "");
      return { count: null, missingTable };
    }
    return { count: res.count ?? 0, missingTable: false };
  } catch {
    return { count: null, missingTable: false };
  }
}

export async function loadAcademicReportsHubData(
  roleScope: AcademicReportsRoleScope,
): Promise<AcademicReportsHubData> {
  const session = await requireActiveUser();
  assertReportsAccess(session, roleScope);

  const emptyFilters: AcademicReportsFilterOptions = {
    campusName: null,
    campusId: null,
    programmes: [],
    academicYears: [],
    batches: [],
    semesters: [],
    sections: [],
  };

  if (!isPublicSupabaseConfigured()) {
    return {
      roleScope,
      configured: false,
      loadError: "Database is not configured.",
      filters: emptyFilters,
      categories: [],
    };
  }

  const basePath = roleScope === "ADMIN" ? "/academics/admin" : "/academics/coordinator";
  const campusId = await resolveOptionalCampusId(session);
  const supabase = await createAuthenticatedServerClient();

  const [
    selectOptions,
    campusRow,
    studentsCount,
    facultyCount,
    attendanceCount,
    assessmentsCount,
    publishedMarksCount,
    timetableCount,
    documentsCount,
    complianceCount,
    housesCount,
  ] = await Promise.all([
    listAcademicSelectOptions().catch(() => null),
    campusId
      ? supabase.from("campuses").select("name").eq("id", campusId).maybeSingle()
      : Promise.resolve({ data: null }),
    safeCount(
      campusId
        ? supabase
            .from("student_academic_enrolments")
            .select("id, sections!inner(campus_id)", { count: "exact", head: true })
            .eq("status", "ACTIVE")
            .eq("sections.campus_id", campusId)
        : supabase
            .from("student_academic_enrolments")
            .select("id", { count: "exact", head: true })
            .eq("status", "ACTIVE"),
    ),
    safeCount(
      campusId
        ? supabase
            .from("faculty_assignments")
            .select("id, sections!inner(campus_id)", { count: "exact", head: true })
            .eq("status", "ACTIVE")
            .eq("sections.campus_id", campusId)
        : supabase
            .from("faculty_assignments")
            .select("id", { count: "exact", head: true })
            .eq("status", "ACTIVE"),
    ),
    safeCount(
      campusId
        ? supabase
            .from("attendance_sessions")
            .select("id, sections!inner(campus_id)", { count: "exact", head: true })
            .eq("sections.campus_id", campusId)
        : supabase.from("attendance_sessions").select("id", { count: "exact", head: true }),
    ),
    safeCount(
      campusId
        ? supabase
            .from("assessments")
            .select("id, sections!inner(campus_id)", { count: "exact", head: true })
            .eq("sections.campus_id", campusId)
        : supabase.from("assessments").select("id", { count: "exact", head: true }),
    ),
    safeCount(
      campusId
        ? supabase
            .from("assessments")
            .select("id, sections!inner(campus_id)", { count: "exact", head: true })
            .in("status", ["PUBLISHED", "COMPLETED", "LOCKED"])
            .eq("sections.campus_id", campusId)
        : supabase
            .from("assessments")
            .select("id", { count: "exact", head: true })
            .in("status", ["PUBLISHED", "COMPLETED", "LOCKED"]),
    ),
    safeCount(
      campusId
        ? supabase
            .from("timetable_slots")
            .select("id, timetable_versions!inner(sections!inner(campus_id))", {
              count: "exact",
              head: true,
            })
            .eq("timetable_versions.sections.campus_id", campusId)
        : supabase.from("timetable_slots").select("id", { count: "exact", head: true }),
    ),
    safeCount(supabase.from("academic_documents").select("id", { count: "exact", head: true })),
    safeCount(
      supabase.from("academic_document_requirements").select("id", { count: "exact", head: true }),
    ),
    roleScope === "ADMIN"
      ? safeCount(
          campusId
            ? supabase
                .from("academic_houses")
                .select("id", { count: "exact", head: true })
                .eq("campus_id", campusId)
            : supabase.from("academic_houses").select("id", { count: "exact", head: true }),
        )
      : Promise.resolve({ count: null, missingTable: false }),
  ]);

  const filters: AcademicReportsFilterOptions = {
    campusName: (campusRow?.data as { name?: string } | null)?.name ?? null,
    campusId,
    programmes: selectOptions?.programmes ?? [],
    academicYears: selectOptions?.academicYears ?? [],
    batches: selectOptions?.batches ?? [],
    semesters: selectOptions?.semesters ?? [],
    sections: selectOptions?.sections ?? [],
  };

  const categories: AcademicReportCategorySummary[] = [
    {
      key: "students",
      title: "Students & Enrolments",
      description: "Active student enrolment roster filtered by programme, batch, semester and section.",
      count: studentsCount.count,
      status: studentsCount.missingTable ? "UNAVAILABLE" : "AVAILABLE",
      statusNote: null,
      detailHref:
        roleScope === "ADMIN" ? "/academics/admin/students" : "/academics/coordinator/enrolments",
      detailLabel: "Open Students",
      supportsExport: !studentsCount.missingTable,
    },
    {
      key: "faculty",
      title: "Faculty & Teaching Assignments",
      description: "Active faculty subject-section teaching assignments and effective dates.",
      count: facultyCount.count,
      status: facultyCount.missingTable ? "UNAVAILABLE" : "AVAILABLE",
      statusNote: null,
      detailHref:
        roleScope === "ADMIN"
          ? "/academics/admin/academic?tab=faculty-assignments"
          : "/academics/coordinator/faculty",
      detailLabel: roleScope === "ADMIN" ? "Open Faculty Assignments" : "Open Faculty",
      supportsExport: !facultyCount.missingTable,
    },
    {
      key: "attendance",
      title: "Attendance",
      description: "Session attendance records by section, subject and date range.",
      count: attendanceCount.count,
      status: attendanceCount.missingTable ? "UNAVAILABLE" : "AVAILABLE",
      statusNote: null,
      detailHref: `${basePath}/attendance`,
      detailLabel: "Open Attendance",
      supportsExport: !attendanceCount.missingTable,
    },
    {
      key: "assessments",
      title: "Assessments",
      description: "Assessment schedules, status summaries and section-level assessment analytics.",
      count: assessmentsCount.count,
      status: assessmentsCount.missingTable ? "UNAVAILABLE" : "AVAILABLE",
      statusNote: null,
      detailHref: `${basePath}/assessments/reports`,
      detailLabel: "Open Assessment Reports",
      secondaryHref: `${basePath}/assessments`,
      secondaryLabel: "List Assessments",
      supportsExport: !assessmentsCount.missingTable,
    },
    {
      key: "marks",
      title: "Marks & Results",
      description: "Published and locked assessment marks summaries and result reports.",
      count: publishedMarksCount.count,
      status: publishedMarksCount.missingTable ? "UNAVAILABLE" : "AVAILABLE",
      statusNote: null,
      detailHref: `${basePath}/marks/reports`,
      detailLabel: "Open Marks Reports",
      secondaryHref: `${basePath}/marks`,
      secondaryLabel: "List Marks",
      supportsExport: !publishedMarksCount.missingTable,
    },
    {
      key: "timetable",
      title: "Timetable",
      description: "Scheduled timetable allocations by section, day, time slot and faculty.",
      count: timetableCount.count,
      status: timetableCount.missingTable ? "UNAVAILABLE" : "AVAILABLE",
      statusNote: null,
      detailHref: `${basePath}/timetable`,
      detailLabel: "Open Timetable",
      supportsExport: !timetableCount.missingTable,
    },
    {
      key: "documents",
      title: "Documents & Compliance",
      description: "Academic document repository inventory and compliance tracking availability.",
      count: documentsCount.count,
      status: complianceCount.missingTable ? "PARTIAL" : "AVAILABLE",
      statusNote: complianceCount.missingTable
        ? "Document Repository is available; compliance tracker tables are not enabled in this environment yet."
        : null,
      detailHref: `${basePath}/documents?tab=repository`,
      detailLabel: "Open Documents",
      supportsExport: !documentsCount.missingTable,
    },
  ];

  if (roleScope === "ADMIN") {
    categories.push({
      key: "houses-mentors",
      title: "Houses & Mentors",
      description: "Campus houses, active status and mentor assignments (Academics Admin only).",
      count: housesCount.count,
      status: housesCount.missingTable ? "UNAVAILABLE" : "AVAILABLE",
      statusNote: null,
      detailHref: "/academics/admin/academic?tab=houses",
      detailLabel: "Open Houses",
      secondaryHref: "/academics/admin/academic?tab=mentors",
      secondaryLabel: "Open Mentors",
      supportsExport: !housesCount.missingTable,
    });
  }

  return {
    roleScope,
    configured: true,
    filters,
    categories,
  };
}

function relationName(value: unknown): string {
  if (!value) return "";
  if (Array.isArray(value)) {
    const first = value[0] as { name?: unknown; full_name?: unknown } | undefined;
    return String(first?.name ?? first?.full_name ?? "");
  }
  if (typeof value === "object") {
    const obj = value as { name?: unknown; full_name?: unknown };
    return String(obj.name ?? obj.full_name ?? "");
  }
  return String(value);
}

export async function exportAcademicReportDataset(input: {
  category: AcademicReportCategoryKey;
  filters: AcademicReportExportFilters;
}): Promise<AcademicReportExportResult> {
  const session = await requireActiveUser();
  const roleScope = assertReportsAccess(session);

  if (input.category === "houses-mentors" && roleScope !== "ADMIN") {
    throw new AppError("FORBIDDEN", "Houses & Mentors reports are restricted to Academics Admin.");
  }

  const campusId = await resolveOptionalCampusId(session);
  const supabase = await createAuthenticatedServerClient();
  const { programmeId, batchId, semesterId, sectionId, dateFrom, dateTo } = input.filters;

  const EXPORT_PAGE_SIZE = 1000;
  const EXPORT_MAX_ROWS = 25_000;
  async function paginateExport<T>(
    buildPage: (
      from: number,
      to: number,
    ) => PromiseLike<{ data: unknown[] | null; error: { code?: string; message?: string } | null }>,
    errorMessage: string,
  ): Promise<T[]> {
    const rows: T[] = [];
    for (let from = 0; from < EXPORT_MAX_ROWS; from += EXPORT_PAGE_SIZE) {
      const { data, error } = await buildPage(from, from + EXPORT_PAGE_SIZE - 1);
      if (error) {
        if (error.code === "57014") {
          throw new AppError(
            "INTERNAL_ERROR",
            "This report export timed out under current load. Please narrow filters and retry.",
          );
        }
        throw new AppError("INTERNAL_ERROR", errorMessage);
      }
      const batch = (data ?? []) as T[];
      rows.push(...batch);
      if (batch.length < EXPORT_PAGE_SIZE) break;
    }
    if (rows.length >= EXPORT_MAX_ROWS) {
      logger.warn("Academics report export reached safety ceiling", {
        category: input.category,
        maxRows: EXPORT_MAX_ROWS,
      });
    }
    return rows;
  }

  switch (input.category) {
    case "students": {
      const data = await paginateExport<Record<string, unknown>>((from, to) => {
        let query = supabase
          .from("student_academic_enrolments")
          .select(
            "id, status, created_at, student_profiles(full_name, register_number), programmes(name), batches(name), semesters(name), sections!inner(name, campus_id)",
          )
          .eq("status", "ACTIVE")
          .order("created_at", { ascending: false })
          .range(from, to);
        if (campusId) query = query.eq("sections.campus_id", campusId);
        if (programmeId) query = query.eq("programme_id", programmeId);
        if (batchId) query = query.eq("batch_id", batchId);
        if (semesterId) query = query.eq("semester_id", semesterId);
        if (sectionId) query = query.eq("section_id", sectionId);
        return query;
      }, "Students report could not be exported.");
      return {
        category: "students",
        title: "Students & Enrolments Report",
        filenameBase: "academics-students-report",
        columns: ["Student Name", "Register Number", "Programme", "Batch", "Semester", "Section", "Status"],
        rows: data.map((row) => {
          const sp = Array.isArray(row.student_profiles)
            ? row.student_profiles[0]
            : row.student_profiles;
          return [
            String((sp as { full_name?: string } | null)?.full_name ?? ""),
            String((sp as { register_number?: string } | null)?.register_number ?? ""),
            relationName(row.programmes),
            relationName(row.batches),
            relationName(row.semesters),
            relationName(row.sections),
            String(row.status ?? ""),
          ];
        }),
      };
    }

    case "faculty": {
      const data = await paginateExport<Record<string, unknown>>((from, to) => {
        let query = supabase
          .from("faculty_assignments")
          .select(
            "id, status, effective_from, effective_to, faculty_profiles(full_name, employee_id), subjects(name), programmes(name), batches(name), semesters(name), sections!inner(name, campus_id)",
          )
          .eq("status", "ACTIVE")
          .order("created_at", { ascending: false })
          .range(from, to);
        if (campusId) query = query.eq("sections.campus_id", campusId);
        if (programmeId) query = query.eq("programme_id", programmeId);
        if (batchId) query = query.eq("batch_id", batchId);
        if (semesterId) query = query.eq("semester_id", semesterId);
        if (sectionId) query = query.eq("section_id", sectionId);
        return query;
      }, "Faculty assignments report could not be exported.");
      return {
        category: "faculty",
        title: "Faculty Teaching Assignments Report",
        filenameBase: "academics-faculty-assignments-report",
        columns: [
          "Faculty Name",
          "Employee ID",
          "Subject",
          "Programme",
          "Batch",
          "Semester",
          "Section",
          "Effective From",
          "Effective To",
          "Status",
        ],
        rows: (data ?? []).map((row) => {
          const fp = Array.isArray(row.faculty_profiles)
            ? row.faculty_profiles[0]
            : row.faculty_profiles;
          return [
            String((fp as { full_name?: string } | null)?.full_name ?? ""),
            String((fp as { employee_id?: string } | null)?.employee_id ?? ""),
            relationName(row.subjects),
            relationName(row.programmes),
            relationName(row.batches),
            relationName(row.semesters),
            relationName(row.sections),
            String(row.effective_from ?? ""),
            String(row.effective_to ?? ""),
            String(row.status ?? ""),
          ];
        }),
      };
    }

    case "attendance": {
      let query = supabase
        .from("attendance_sessions")
        .select(
          "id, session_date, status, subjects(name), sections!inner(name, campus_id, batch_id, semester_id)",
        )
        .order("session_date", { ascending: false })
        .limit(1000);
      if (campusId) query = query.eq("sections.campus_id", campusId);
      if (sectionId) query = query.eq("section_id", sectionId);
      if (dateFrom) query = query.gte("session_date", dateFrom);
      if (dateTo) query = query.lte("session_date", dateTo);
      const { data, error } = await query;
      if (error) throw new AppError("INTERNAL_ERROR", "Attendance report could not be exported.");
      return {
        category: "attendance",
        title: "Attendance Sessions Report",
        filenameBase: "academics-attendance-report",
        columns: ["Session Date", "Section", "Subject", "Status"],
        rows: (data ?? []).map((row) => [
          String(row.session_date ?? ""),
          relationName(row.sections),
          relationName(row.subjects),
          String(row.status ?? ""),
        ]),
      };
    }

    case "assessments":
    case "marks": {
      let query = supabase
        .from("assessments")
        .select(
          "id, title, assessment_type, status, max_marks, scheduled_date, subjects(name), sections!inner(name, campus_id)",
        )
        .order("scheduled_date", { ascending: false })
        .limit(1000);
      if (campusId) query = query.eq("sections.campus_id", campusId);
      if (sectionId) query = query.eq("section_id", sectionId);
      if (input.category === "marks") {
        query = query.in("status", ["PUBLISHED", "COMPLETED", "LOCKED"]);
      }
      if (dateFrom) query = query.gte("scheduled_date", dateFrom);
      if (dateTo) query = query.lte("scheduled_date", dateTo);
      const { data, error } = await query;
      if (error) throw new AppError("INTERNAL_ERROR", "Assessment report could not be exported.");
      return {
        category: input.category,
        title: input.category === "marks" ? "Marks & Results Summary Report" : "Assessments Report",
        filenameBase:
          input.category === "marks" ? "academics-marks-report" : "academics-assessments-report",
        columns: ["Title", "Type", "Subject", "Section", "Scheduled Date", "Max Marks", "Status"],
        rows: (data ?? []).map((row) => [
          String(row.title ?? ""),
          String(row.assessment_type ?? ""),
          relationName(row.subjects),
          relationName(row.sections),
          String(row.scheduled_date ?? ""),
          row.max_marks ?? "",
          String(row.status ?? ""),
        ]),
      };
    }

    case "timetable": {
      let query = supabase
        .from("timetable_slots")
        .select(
          "id, day_of_week, start_time, end_time, room_label, subjects(name), faculty_profiles(full_name), timetable_versions!inner(status, sections!inner(id, name, campus_id))",
        )
        .limit(1000);
      if (campusId) query = query.eq("timetable_versions.sections.campus_id", campusId);
      if (sectionId) query = query.eq("timetable_versions.sections.id", sectionId);
      const { data, error } = await query;
      if (error) throw new AppError("INTERNAL_ERROR", "Timetable report could not be exported.");
      return {
        category: "timetable",
        title: "Timetable Allocations Report",
        filenameBase: "academics-timetable-report",
        columns: ["Day", "Start Time", "End Time", "Subject", "Faculty", "Room"],
        rows: (data ?? []).map((row) => [
          String(row.day_of_week ?? ""),
          String(row.start_time ?? ""),
          String(row.end_time ?? ""),
          relationName(row.subjects),
          relationName(row.faculty_profiles),
          String(row.room_label ?? ""),
        ]),
      };
    }

    case "documents": {
      const { data, error } = await supabase
        .from("academic_documents")
        .select("id, title, document_type, status, created_at")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw new AppError("INTERNAL_ERROR", "Documents report could not be exported.");
      return {
        category: "documents",
        title: "Academic Documents Inventory Report",
        filenameBase: "academics-documents-report",
        columns: ["Title", "Type", "Status", "Created At"],
        rows: (data ?? []).map((row) => [
          String(row.title ?? ""),
          String(row.document_type ?? ""),
          String(row.status ?? ""),
          String(row.created_at ?? ""),
        ]),
      };
    }

    case "houses-mentors": {
      let query = supabase
        .from("academic_houses")
        .select("id, code, name, status, display_order")
        .order("display_order", { ascending: true })
        .limit(500);
      if (campusId) query = query.eq("campus_id", campusId);
      const { data, error } = await query;
      if (error) throw new AppError("INTERNAL_ERROR", "Houses & Mentors report could not be exported.");
      return {
        category: "houses-mentors",
        title: "Houses & Mentors Report",
        filenameBase: "academics-houses-mentors-report",
        columns: ["Code", "House Name", "Status", "Display Order"],
        rows: (data ?? []).map((row) => [
          String(row.code ?? ""),
          String(row.name ?? ""),
          String(row.status ?? ""),
          row.display_order ?? 0,
        ]),
      };
    }
  }
}

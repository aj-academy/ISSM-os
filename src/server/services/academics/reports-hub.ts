import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser, type SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listAcademicReportFilterOptions } from "@/server/services/academic-mapping/options";
import {
  loadSuperAdminCampusView,
  resolveActorCampusIdForSession,
} from "@/server/services/campuses/access";
import { hasAnyRole, isGlobalSuperAdminRole } from "@/types/roles";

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
  if (isGlobalSuperAdminRole(session.roles)) {
    return (await loadSuperAdminCampusView())?.selected?.id ?? null;
  }
  if (session.activeCampusIds?.length === 1) {
    return session.activeCampusIds[0] ?? null;
  }
  try {
    return await resolveActorCampusIdForSession(session);
  } catch {
    return null;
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
      loadError: "This page cannot be loaded right now. Try again later or contact your administrator.",
      filters: emptyFilters,
      categories: [],
    };
  }

  const basePath = roleScope === "ADMIN" ? "/academics/admin" : "/academics/coordinator";
  const campusId = await resolveOptionalCampusId(session);
  const supabase = await createAuthenticatedServerClient();

  // Hub first paint: filter options only. Exact category counts previously ran 9+ nested
  // PostgREST head counts in parallel (~44s p95) and amplified 57014 under desk load.
  // Counts stay null/PARTIAL — export and detail routes remain the source of truth.
  const [selectOptions, campusRow] = await Promise.all([
    listAcademicReportFilterOptions(campusId).catch(() => null),
    campusId
      ? supabase.from("campuses").select("name").eq("id", campusId).maybeSingle()
      : Promise.resolve({ data: null }),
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

  const deferredCountNote = "Open the detail view or export for live totals.";

  const categories: AcademicReportCategorySummary[] = [
    {
      key: "students",
      title: "Students & Enrolments",
      description: "Active student enrolment roster filtered by programme, batch, semester and section.",
      count: null,
      status: "PARTIAL",
      statusNote: deferredCountNote,
      detailHref:
        roleScope === "ADMIN" ? "/academics/admin/students" : "/academics/coordinator/enrolments",
      detailLabel: "Open Students",
      supportsExport: true,
    },
    {
      key: "faculty",
      title: "Faculty & Teaching Assignments",
      description: "Active faculty subject-section teaching assignments and effective dates.",
      count: null,
      status: "PARTIAL",
      statusNote: deferredCountNote,
      detailHref:
        roleScope === "ADMIN"
          ? "/academics/admin/academic?tab=faculty-assignments"
          : "/academics/coordinator/faculty",
      detailLabel: roleScope === "ADMIN" ? "Open Faculty Assignments" : "Open Faculty",
      supportsExport: true,
    },
    {
      key: "attendance",
      title: "Attendance",
      description: "Session attendance records by section, subject and date range.",
      count: null,
      status: "PARTIAL",
      statusNote: deferredCountNote,
      detailHref: `${basePath}/attendance`,
      detailLabel: "Open Attendance",
      supportsExport: true,
    },
    {
      key: "assessments",
      title: "Assessments",
      description: "Assessment schedules, status summaries and section-level assessment analytics.",
      count: null,
      status: "PARTIAL",
      statusNote: deferredCountNote,
      detailHref: `${basePath}/assessments/reports`,
      detailLabel: "Open Assessment Reports",
      secondaryHref: `${basePath}/assessments`,
      secondaryLabel: "Assessments",
      supportsExport: true,
    },
    {
      key: "marks",
      title: "Marks & Results",
      description: "Published and locked assessment marks summaries and result reports.",
      count: null,
      status: "PARTIAL",
      statusNote: deferredCountNote,
      detailHref: `${basePath}/marks/reports`,
      detailLabel: "Open Marks Reports",
      secondaryHref: `${basePath}/marks`,
      secondaryLabel: "Marks",
      supportsExport: true,
    },
    {
      key: "timetable",
      title: "Timetable",
      description: "Scheduled timetable allocations by section, day, time slot and faculty.",
      count: null,
      status: "PARTIAL",
      statusNote: deferredCountNote,
      detailHref: `${basePath}/timetable`,
      detailLabel: "Open Timetable",
      supportsExport: true,
    },
    {
      key: "documents",
      title: "Documents & Compliance",
      description: "Academic document repository inventory and compliance tracking availability.",
      count: null,
      status: "PARTIAL",
      statusNote: deferredCountNote,
      detailHref: `${basePath}/documents?tab=repository`,
      detailLabel: "Open Documents",
      supportsExport: true,
    },
  ];

  if (roleScope === "ADMIN") {
    categories.push({
      key: "houses-mentors",
      title: "Houses & Mentors",
      description: "Campus houses, active status and mentor assignments (Academics Admin only).",
      count: null,
      status: "PARTIAL",
      statusNote: deferredCountNote,
      detailHref: "/academics/admin/academic?tab=houses",
      detailLabel: "Open Houses",
      secondaryHref: "/academics/admin/academic?tab=mentors",
      secondaryLabel: "Open Mentors",
      supportsExport: true,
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
      const data = await paginateExport<Record<string, unknown>>((from, to) => {
        let query = supabase
          .from("academic_attendance_sessions")
          .select(
            "id, attendance_date, mode, conduct_status, status, subjects(name), sections!inner(name, campus_id, batch_id, semester_id)",
          )
          .order("attendance_date", { ascending: false })
          .range(from, to);
        if (campusId) query = query.eq("sections.campus_id", campusId);
        if (programmeId) query = query.eq("programme_id", programmeId);
        if (batchId) query = query.eq("batch_id", batchId);
        if (semesterId) query = query.eq("semester_id", semesterId);
        if (sectionId) query = query.eq("section_id", sectionId);
        if (dateFrom) query = query.gte("attendance_date", dateFrom);
        if (dateTo) query = query.lte("attendance_date", dateTo);
        return query;
      }, "Attendance report could not be exported.");
      return {
        category: "attendance",
        title: "Attendance Sessions Report",
        filenameBase: "academics-attendance-report",
        columns: ["Attendance Date", "Mode", "Section", "Subject", "Conduct", "Status"],
        rows: data.map((row) => [
          String(row.attendance_date ?? ""),
          String(row.mode ?? ""),
          relationName(row.sections),
          relationName(row.subjects),
          String(row.conduct_status ?? ""),
          String(row.status ?? ""),
        ]),
      };
    }

    case "assessments":
    case "marks": {
      const data = await paginateExport<Record<string, unknown>>((from, to) => {
        let query = supabase
          .from("academic_assessments")
          .select(
            "id, title, assessment_type, status, marks_status, maximum_marks, starts_at, subjects(name), sections!inner(name, campus_id)",
          )
          .order("starts_at", { ascending: false })
          .range(from, to);
        if (campusId) query = query.eq("sections.campus_id", campusId);
        if (programmeId) query = query.eq("programme_id", programmeId);
        if (batchId) query = query.eq("batch_id", batchId);
        if (semesterId) query = query.eq("semester_id", semesterId);
        if (sectionId) query = query.eq("section_id", sectionId);
        if (input.category === "marks") {
          query = query.in("marks_status", ["SUBMITTED", "LOCKED", "PUBLISHED"]);
        }
        if (dateFrom) query = query.gte("starts_at", `${dateFrom}T00:00:00.000Z`);
        if (dateTo) query = query.lte("starts_at", `${dateTo}T23:59:59.999Z`);
        return query;
      }, "Assessment report could not be exported.");
      return {
        category: input.category,
        title: input.category === "marks" ? "Marks & Results Summary Report" : "Assessments Report",
        filenameBase:
          input.category === "marks" ? "academics-marks-report" : "academics-assessments-report",
        columns: [
          "Title",
          "Type",
          "Subject",
          "Section",
          "Scheduled Date",
          "Max Marks",
          input.category === "marks" ? "Marks Status" : "Status",
        ],
        rows: data.map((row) => [
          String(row.title ?? ""),
          String(row.assessment_type ?? ""),
          relationName(row.subjects),
          relationName(row.sections),
          row.starts_at ? String(row.starts_at).slice(0, 10) : "",
          row.maximum_marks != null ? Number(row.maximum_marks) : "",
          String(input.category === "marks" ? (row.marks_status ?? "") : (row.status ?? "")),
        ]),
      };
    }

    case "timetable": {
      const data = await paginateExport<Record<string, unknown>>((from, to) => {
        let query = supabase
          .from("timetable_entries")
          .select(
            "id, day_of_week, specific_date, start_time, end_time, room, status, faculty_assignments!inner(programme_id, batch_id, semester_id, section_id, subjects(name), faculty_profiles(full_name), sections!inner(id, name, campus_id))",
          )
          .order("specific_date", { ascending: false, nullsFirst: false })
          .range(from, to);
        if (campusId) query = query.eq("faculty_assignments.sections.campus_id", campusId);
        if (programmeId) query = query.eq("faculty_assignments.programme_id", programmeId);
        if (batchId) query = query.eq("faculty_assignments.batch_id", batchId);
        if (semesterId) query = query.eq("faculty_assignments.semester_id", semesterId);
        if (sectionId) query = query.eq("faculty_assignments.section_id", sectionId);
        return query;
      }, "Timetable report could not be exported.");
      return {
        category: "timetable",
        title: "Timetable Allocations Report",
        filenameBase: "academics-timetable-report",
        columns: ["Date / Day", "Start Time", "End Time", "Section", "Subject", "Faculty", "Room", "Status"],
        rows: data.map((row) => {
          const fa = Array.isArray(row.faculty_assignments)
            ? (row.faculty_assignments[0] as Record<string, unknown> | undefined)
            : (row.faculty_assignments as Record<string, unknown> | null);
          return [
            String(row.specific_date ?? row.day_of_week ?? ""),
            String(row.start_time ?? ""),
            String(row.end_time ?? ""),
            relationName(fa?.sections),
            relationName(fa?.subjects),
            relationName(fa?.faculty_profiles),
            String(row.room ?? ""),
            String(row.status ?? ""),
          ];
        }),
      };
    }

    case "documents": {
      const data = await paginateExport<Record<string, unknown>>((from, to) => {
        return supabase
          .from("academic_documents")
          .select("id, title, category, owner_type, status, created_at")
          .order("created_at", { ascending: false })
          .range(from, to);
      }, "Documents report could not be exported.");
      return {
        category: "documents",
        title: "Academic Documents Inventory Report",
        filenameBase: "academics-documents-report",
        columns: ["Title", "Category", "Owner Type", "Status", "Created At"],
        rows: data.map((row) => [
          String(row.title ?? ""),
          String(row.category ?? ""),
          String(row.owner_type ?? ""),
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

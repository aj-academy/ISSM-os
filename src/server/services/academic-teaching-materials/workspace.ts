import "server-only";

import type { TeachingMaterialsListQuery } from "@/lib/academic/teaching-materials-list-query";
import {
  FACULTY_TEACHING_MATERIALS_PATH,
  STUDENT_TEACHING_MATERIALS_PATH,
  teachingMaterialsUploadEnabled,
} from "@/lib/academic/teaching-materials-ui";
import { isAppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import type { SessionUser } from "@/server/authz/require-user";
import {
  getAcademicTeachingMaterialsService,
  type TeachingMaterialsPersistence,
} from "@/server/services/academic-teaching-materials/service";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import {
  ACADEMIC_TEACHING_MATERIAL_CATEGORIES,
  ACADEMIC_TEACHING_MATERIAL_CATEGORY_LABELS,
  ACADEMIC_TEACHING_MATERIAL_STATUSES,
  ACADEMIC_TEACHING_MATERIAL_STATUS_LABELS,
  type AcademicTeachingMaterialAssignmentOption,
  type AcademicTeachingMaterialKpiSummary,
  type AcademicTeachingMaterialListRow,
} from "@/types/academic-teaching-materials";

export type FacultyTeachingMaterialsPageData = {
  role: "FACULTY";
  persistence: TeachingMaterialsPersistence;
  items: AcademicTeachingMaterialListRow[];
  total: number;
  page: number;
  pageSize: number;
  q: string;
  status: TeachingMaterialsListQuery["status"];
  subjectId: TeachingMaterialsListQuery["subjectId"];
  listBasePath: string;
  message: string | null;
  loadError?: string;
  canUpload: boolean;
  uploadEnabled: boolean;
  categories: Array<{ value: string; label: string }>;
  statuses: Array<{ value: string; label: string }>;
  assignmentOptions: AcademicTeachingMaterialAssignmentOption[];
  subjectFilterOptions: Array<{ value: string; label: string }>;
  kpis: AcademicTeachingMaterialKpiSummary;
  institutionTimeZone: string | null;
};

export type StudentTeachingMaterialsPageData = {
  role: "STUDENT";
  persistence: TeachingMaterialsPersistence;
  items: AcademicTeachingMaterialListRow[];
  total: number;
  page: number;
  pageSize: number;
  q: string;
  subjectId: TeachingMaterialsListQuery["subjectId"];
  listBasePath: string;
  message: string | null;
  loadError?: string;
  subjectFilterOptions: Array<{ value: string; label: string }>;
  institutionTimeZone: string | null;
};

function subjectOptionsFromAssignments(options: AcademicTeachingMaterialAssignmentOption[]) {
  const byId = new Map<string, string>();
  for (const row of options) {
    if (!byId.has(row.subjectId)) {
      const label = row.subjectCode
        ? `${row.subjectName} (${row.subjectCode})`
        : row.subjectName;
      byId.set(row.subjectId, label);
    }
  }
  return [...byId.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function subjectOptionsFromItems(items: AcademicTeachingMaterialListRow[]) {
  const byId = new Map<string, string>();
  for (const row of items) {
    if (!byId.has(row.subjectId)) byId.set(row.subjectId, row.subjectName);
  }
  return [...byId.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export async function loadFacultyTeachingMaterialsPage(
  session: SessionUser,
  query: TeachingMaterialsListQuery,
): Promise<FacultyTeachingMaterialsPageData> {
  const service = getAcademicTeachingMaterialsService();
  const persistence = service.persistence();
  const base: FacultyTeachingMaterialsPageData = {
    role: "FACULTY",
    persistence,
    items: [],
    total: 0,
    page: query.page,
    pageSize: query.pageSize,
    q: query.q,
    status: query.status,
    subjectId: query.subjectId,
    listBasePath: FACULTY_TEACHING_MATERIALS_PATH,
    message: null,
    canUpload: persistence === "READY",
    uploadEnabled: teachingMaterialsUploadEnabled(persistence),
    categories: ACADEMIC_TEACHING_MATERIAL_CATEGORIES.map((value) => ({
      value,
      label: ACADEMIC_TEACHING_MATERIAL_CATEGORY_LABELS[value],
    })),
    statuses: ACADEMIC_TEACHING_MATERIAL_STATUSES.map((value) => ({
      value,
      label: ACADEMIC_TEACHING_MATERIAL_STATUS_LABELS[value],
    })),
    assignmentOptions: [],
    subjectFilterOptions: [],
    kpis: { total: 0, draft: 0, published: 0, archived: 0 },
    institutionTimeZone: null,
  };

  if (!isPublicSupabaseConfigured() || persistence !== "READY") {
    return {
      ...base,
      message: "Teaching materials is unavailable until Supabase is configured.",
    };
  }

  try {
    const [list, kpis, assignmentOptions, institutionTimeZone] = await Promise.all([
      service.listForFaculty({
        q: query.q,
        status: query.status,
        subjectId: query.subjectId,
        page: query.page,
        pageSize: query.pageSize,
      }),
      service.summarizeFacultyKpis(),
      service.listFacultyAssignmentOptions(),
      getInstitutionTimezone(session.user.institution_id).catch(() => null),
    ]);

    return {
      ...base,
      persistence: list.persistence,
      items: list.items,
      total: list.total,
      message: list.message,
      assignmentOptions,
      subjectFilterOptions: subjectOptionsFromAssignments(assignmentOptions),
      kpis,
      institutionTimeZone,
      canUpload: list.persistence === "READY" && assignmentOptions.length > 0,
      uploadEnabled:
        teachingMaterialsUploadEnabled(list.persistence) && assignmentOptions.length > 0,
    };
  } catch (error) {
    return {
      ...base,
      persistence: "UNAVAILABLE",
      canUpload: false,
      uploadEnabled: false,
      loadError: isAppError(error)
        ? error.message
        : "Teaching materials could not be loaded.",
    };
  }
}

export async function loadStudentTeachingMaterialsPage(
  session: SessionUser,
  query: TeachingMaterialsListQuery,
): Promise<StudentTeachingMaterialsPageData> {
  const service = getAcademicTeachingMaterialsService();
  const persistence = service.persistence();
  const base: StudentTeachingMaterialsPageData = {
    role: "STUDENT",
    persistence,
    items: [],
    total: 0,
    page: query.page,
    pageSize: query.pageSize,
    q: query.q,
    subjectId: query.subjectId,
    listBasePath: STUDENT_TEACHING_MATERIALS_PATH,
    message: null,
    subjectFilterOptions: [],
    institutionTimeZone: null,
  };

  if (!isPublicSupabaseConfigured() || persistence !== "READY") {
    return {
      ...base,
      message: "Teaching materials is unavailable until Supabase is configured.",
    };
  }

  try {
    const [list, allSubjectsList, institutionTimeZone] = await Promise.all([
      service.listForStudent({
        q: query.q,
        subjectId: query.subjectId,
        page: query.page,
        pageSize: query.pageSize,
      }),
      query.subjectId
        ? service.listForStudent({
            q: "",
            subjectId: "",
            page: 1,
            pageSize: 100,
          })
        : Promise.resolve(null),
      getInstitutionTimezone(session.user.institution_id).catch(() => null),
    ]);

    return {
      ...base,
      persistence: list.persistence,
      items: list.items,
      total: list.total,
      message: list.message,
      subjectFilterOptions: subjectOptionsFromItems(allSubjectsList?.items ?? list.items),
      institutionTimeZone,
    };
  } catch (error) {
    return {
      ...base,
      persistence: "UNAVAILABLE",
      loadError: isAppError(error)
        ? error.message
        : "Teaching materials could not be loaded.",
    };
  }
}

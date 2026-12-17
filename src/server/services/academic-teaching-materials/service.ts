import "server-only";

import { randomUUID } from "node:crypto";
import {
  isTeachingMaterialsSchemaMissing,
  mapTeachingMaterialsDbError,
  TEACHING_MATERIALS_SCHEMA_UNAVAILABLE_MESSAGE,
} from "@/lib/academic/teaching-materials-db-errors";
import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  validateAcademicTeachingMaterialDraftUpdate,
  validateAcademicTeachingMaterialUploadInput,
} from "@/lib/validation/academic-teaching-materials";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { getFacultyAssignmentsFromSession } from "@/server/authz/academic-access";
import { listOwnFacultyAssignmentsLabeled } from "@/server/services/academic-mapping/assignments";
import {
  ACADEMIC_TEACHING_MATERIALS_BUCKET,
  ACADEMIC_TEACHING_MATERIALS_SIGNED_URL_TTL_SECONDS,
  type AcademicTeachingMaterialAssignmentOption,
  type AcademicTeachingMaterialCategory,
  type AcademicTeachingMaterialDraftUpdateInput,
  type AcademicTeachingMaterialKpiSummary,
  type AcademicTeachingMaterialListFilters,
  type AcademicTeachingMaterialListRow,
  type AcademicTeachingMaterialStatus,
  type AcademicTeachingMaterialUploadInput,
} from "@/types/academic-teaching-materials";

export type TeachingMaterialsPersistence = "READY" | "UNAVAILABLE" | "NOT_CONFIGURED";

export type TeachingMaterialsListResult = {
  persistence: TeachingMaterialsPersistence;
  items: AcademicTeachingMaterialListRow[];
  total: number;
  message: string | null;
};

export type TeachingMaterialsMutationResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

type MaterialRow = {
  id: string;
  institution_id: string;
  faculty_profile_id: string;
  subject_id: string;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  title: string;
  description: string | null;
  category: string;
  storage_path: string;
  original_file_name: string;
  mime_type: string;
  file_size_bytes: number;
  status: string;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

type TargetRow = {
  material_id: string;
  faculty_assignment_id: string;
  section_id: string;
};

function safeFileName(name: string) {
  return name.replace(/[^\w.\-()+ ]+/g, "_").slice(0, 180);
}

function buildTeachingStoragePath(input: {
  institutionId: string;
  facultyProfileId: string;
  materialId: string;
  fileName: string;
}) {
  return [
    input.institutionId,
    "teaching",
    input.facultyProfileId,
    input.materialId,
    safeFileName(input.fileName),
  ].join("/");
}

async function resolveInstitutionId(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
) {
  const { data, error } = await supabase.rpc("current_app_user_institution_id");
  if (error || !data) return null;
  return String(data);
}

function nestedName(value: unknown): string {
  if (!value) return "";
  if (Array.isArray(value)) {
    const first = value[0] as { name?: string | null; code?: string | null } | undefined;
    return String(first?.name ?? "").trim();
  }
  if (typeof value === "object") {
    return String((value as { name?: string | null }).name ?? "").trim();
  }
  return "";
}

function nestedCode(value: unknown): string | null {
  if (!value) return null;
  if (Array.isArray(value)) {
    const first = value[0] as { code?: string | null } | undefined;
    const code = String(first?.code ?? "").trim();
    return code || null;
  }
  if (typeof value === "object") {
    const code = String((value as { code?: string | null }).code ?? "").trim();
    return code || null;
  }
  return null;
}

export function mapLabeledAssignmentsToOptions(
  rows: Array<Record<string, unknown>>,
): AcademicTeachingMaterialAssignmentOption[] {
  return rows.map((row) => ({
    assignmentId: String(row.id),
    subjectId: String(row.subject_id),
    subjectName: nestedName(row.subjects) || "Subject",
    subjectCode: nestedCode(row.subjects),
    programmeId: String(row.programme_id),
    programmeName: nestedName(row.programmes) || "Programme",
    batchId: String(row.batch_id),
    batchName: nestedName(row.batches) || "Batch",
    semesterId: String(row.semester_id),
    semesterName: nestedName(row.semesters) || "Semester",
    sectionId: String(row.section_id),
    sectionName: nestedName(row.sections) || "Section",
  }));
}

async function loadNameMaps(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  rows: MaterialRow[],
  targets: TargetRow[],
) {
  const subjectIds = [...new Set(rows.map((r) => r.subject_id))];
  const programmeIds = [...new Set(rows.map((r) => r.programme_id))];
  const batchIds = [...new Set(rows.map((r) => r.batch_id))];
  const semesterIds = [...new Set(rows.map((r) => r.semester_id))];
  const sectionIds = [...new Set(targets.map((t) => t.section_id))];
  const facultyIds = [...new Set(rows.map((r) => r.faculty_profile_id))];

  const institutionId = rows[0]?.institution_id ?? null;
  const facultyClient =
    facultyIds.length > 0 && institutionId && isServiceRoleConfigured()
      ? createServiceRoleClient({ requestTimeoutMs: 6_000 })
      : supabase;

  const [subjectsRes, programmesRes, batchesRes, semestersRes, sectionsRes, facultyRes] =
    await Promise.all([
      subjectIds.length
        ? supabase.from("subjects").select("id, name").in("id", subjectIds).limit(subjectIds.length)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
      programmeIds.length
        ? supabase
            .from("programmes")
            .select("id, name")
            .in("id", programmeIds)
            .limit(programmeIds.length)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
      batchIds.length
        ? supabase.from("batches").select("id, name").in("id", batchIds).limit(batchIds.length)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
      semesterIds.length
        ? supabase
            .from("semesters")
            .select("id, name")
            .in("id", semesterIds)
            .limit(semesterIds.length)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
      sectionIds.length
        ? supabase.from("sections").select("id, name").in("id", sectionIds).limit(sectionIds.length)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
      facultyIds.length
        ? (institutionId
            ? facultyClient
                .from("faculty_profiles")
                .select("id, full_name")
                .eq("institution_id", institutionId)
                .in("id", facultyIds)
                .limit(facultyIds.length)
            : facultyClient
                .from("faculty_profiles")
                .select("id, full_name")
                .in("id", facultyIds)
                .limit(facultyIds.length))
        : Promise.resolve({
            data: [] as Array<{ id: string; full_name: string | null }>,
            error: null,
          }),
    ]);

  if (
    subjectsRes.error ||
    programmesRes.error ||
    batchesRes.error ||
    semestersRes.error ||
    sectionsRes.error ||
    facultyRes.error
  ) {
    throw new AppError("INTERNAL_ERROR", "Teaching materials labels could not be loaded.");
  }

  return {
    subjectNameById: new Map((subjectsRes.data ?? []).map((r) => [r.id, String(r.name ?? "")])),
    programmeNameById: new Map((programmesRes.data ?? []).map((r) => [r.id, String(r.name ?? "")])),
    batchNameById: new Map((batchesRes.data ?? []).map((r) => [r.id, String(r.name ?? "")])),
    semesterNameById: new Map((semestersRes.data ?? []).map((r) => [r.id, String(r.name ?? "")])),
    sectionNameById: new Map((sectionsRes.data ?? []).map((r) => [r.id, String(r.name ?? "")])),
    facultyNameById: new Map(
      (facultyRes.data ?? []).map((r) => [r.id, String(r.full_name ?? "").trim() || null]),
    ),
  };
}

function toListRow(
  row: MaterialRow,
  targets: TargetRow[],
  names: Awaited<ReturnType<typeof loadNameMaps>>,
): AcademicTeachingMaterialListRow {
  const materialTargets = targets.filter((t) => t.material_id === row.id);
  const sectionNames = materialTargets
    .map((t) => names.sectionNameById.get(t.section_id) || "Section")
    .filter(Boolean);
  return {
    id: row.id,
    institutionId: row.institution_id,
    facultyProfileId: row.faculty_profile_id,
    facultyName: names.facultyNameById.get(row.faculty_profile_id) ?? null,
    subjectId: row.subject_id,
    subjectName: names.subjectNameById.get(row.subject_id) || "Subject",
    programmeId: row.programme_id,
    programmeName: names.programmeNameById.get(row.programme_id) || "Programme",
    batchId: row.batch_id,
    batchName: names.batchNameById.get(row.batch_id) || "Batch",
    semesterId: row.semester_id,
    semesterName: names.semesterNameById.get(row.semester_id) || "Semester",
    title: row.title,
    description: row.description,
    category: row.category as AcademicTeachingMaterialCategory,
    mimeType: row.mime_type,
    fileName: row.original_file_name,
    fileSizeBytes: Number(row.file_size_bytes),
    status: row.status as AcademicTeachingMaterialStatus,
    sectionNames,
    assignmentIds: materialTargets.map((t) => t.faculty_assignment_id),
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listMaterials(
  filters: AcademicTeachingMaterialListFilters | undefined,
  opts: { facultyOnly: boolean; studentPublishedOnly: boolean },
): Promise<TeachingMaterialsListResult> {
  if (!isPublicSupabaseConfigured()) {
    return {
      persistence: "NOT_CONFIGURED",
      items: [],
      total: 0,
      message: "Teaching materials is unavailable until Supabase is configured.",
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const page = Math.max(1, filters?.page ?? 1);
  const pageSize = Math.max(1, Math.min(100, filters?.pageSize ?? DEFAULT_PAGE_SIZE));
  const from = (page - 1) * pageSize;

  let query = supabase
    .from("academic_teaching_materials")
    .select(
      "id, institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, title, description, category, storage_path, original_file_name, mime_type, file_size_bytes, status, published_at, created_at, updated_at",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .range(from, from + pageSize - 1);

  if (opts.facultyOnly) {
    const { data: facultyId, error: facultyError } = await supabase.rpc(
      "current_faculty_profile_id",
    );
    if (facultyError || !facultyId) {
      return {
        persistence: "READY",
        items: [],
        total: 0,
        message: "Faculty profile is required for teaching materials.",
      };
    }
    query = query.eq("faculty_profile_id", String(facultyId));
  }

  if (opts.studentPublishedOnly) {
    query = query.eq("status", "PUBLISHED");
  } else if (filters?.status && filters.status !== "ALL") {
    query = query.eq("status", filters.status);
  }

  if (filters?.subjectId && filters.subjectId !== "ALL") {
    query = query.eq("subject_id", filters.subjectId);
  }

  const searchFilters = postgrestIlikeOr(["title", "original_file_name", "description"], filters?.q);
  if (searchFilters) query = query.or(searchFilters);

  const { data, error, count } = await query;
  if (error) {
    if (isTeachingMaterialsSchemaMissing(error)) {
      return {
        persistence: "UNAVAILABLE",
        items: [],
        total: 0,
        message: TEACHING_MATERIALS_SCHEMA_UNAVAILABLE_MESSAGE,
      };
    }
    throw new AppError("INTERNAL_ERROR", "Teaching materials could not be loaded.");
  }

  const rows = (data ?? []) as MaterialRow[];
  if (rows.length === 0) {
    return { persistence: "READY", items: [], total: count ?? 0, message: null };
  }

  const materialIds = rows.map((r) => r.id);
  const { data: targetData, error: targetError } = await supabase
    .from("academic_teaching_material_targets")
    .select("material_id, faculty_assignment_id, section_id")
    .in("material_id", materialIds)
    .limit(Math.max(materialIds.length * 20, 50));
  if (targetError) {
    throw new AppError("INTERNAL_ERROR", "Teaching material sections could not be loaded.");
  }

  const targets = (targetData ?? []) as TargetRow[];
  const names = await loadNameMaps(supabase, rows, targets);
  return {
    persistence: "READY",
    items: rows.map((row) => toListRow(row, targets, names)),
    total: count ?? 0,
    message: null,
  };
}

async function countByStatus(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  facultyProfileId: string,
  status?: AcademicTeachingMaterialStatus,
) {
  let query = supabase
    .from("academic_teaching_materials")
    .select("id", { count: "exact", head: true })
    .eq("faculty_profile_id", facultyProfileId);
  if (status) query = query.eq("status", status);
  const { count, error } = await query;
  if (error) return 0;
  return count ?? 0;
}

export function getAcademicTeachingMaterialsService() {
  return {
    persistence(): TeachingMaterialsPersistence {
      if (!isPublicSupabaseConfigured()) return "NOT_CONFIGURED";
      return "READY";
    },

    async listForFaculty(
      filters?: AcademicTeachingMaterialListFilters,
    ): Promise<TeachingMaterialsListResult> {
      // Ensure caller has active assignments context (authz surface).
      await getFacultyAssignmentsFromSession();
      return listMaterials(filters, { facultyOnly: true, studentPublishedOnly: false });
    },

    async listForStudent(
      filters?: AcademicTeachingMaterialListFilters,
    ): Promise<TeachingMaterialsListResult> {
      return listMaterials(
        { ...filters, status: "PUBLISHED" },
        { facultyOnly: false, studentPublishedOnly: true },
      );
    },

    async summarizeFacultyKpis(): Promise<AcademicTeachingMaterialKpiSummary> {
      if (!isPublicSupabaseConfigured()) {
        return { total: 0, draft: 0, published: 0, archived: 0 };
      }
      const supabase = await createAuthenticatedServerClient();
      const { data: facultyId } = await supabase.rpc("current_faculty_profile_id");
      if (!facultyId) return { total: 0, draft: 0, published: 0, archived: 0 };
      const id = String(facultyId);
      const [total, draft, published, archived] = await Promise.all([
        countByStatus(supabase, id),
        countByStatus(supabase, id, "DRAFT"),
        countByStatus(supabase, id, "PUBLISHED"),
        countByStatus(supabase, id, "ARCHIVED"),
      ]);
      return { total, draft, published, archived };
    },

    async listFacultyAssignmentOptions(): Promise<AcademicTeachingMaterialAssignmentOption[]> {
      if (!isPublicSupabaseConfigured()) return [];
      const labeled = await listOwnFacultyAssignmentsLabeled();
      return mapLabeledAssignmentsToOptions(labeled as Array<Record<string, unknown>>);
    },

    async getDownloadUrl(
      materialId: string,
    ): Promise<TeachingMaterialsMutationResult<{ url: string; expiresInSeconds: number }>> {
      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase
        .from("academic_teaching_materials")
        .select("storage_path")
        .eq("id", materialId)
        .maybeSingle();
      if (error) return mapTeachingMaterialsDbError(error);
      if (!data?.storage_path) {
        return {
          ok: false,
          code: "TEACHING_MATERIAL_NOT_FOUND",
          message: "This teaching material could not be found.",
        };
      }
      const signed = await supabase.storage
        .from(ACADEMIC_TEACHING_MATERIALS_BUCKET)
        .createSignedUrl(
          String(data.storage_path),
          ACADEMIC_TEACHING_MATERIALS_SIGNED_URL_TTL_SECONDS,
        );
      if (signed.error || !signed.data?.signedUrl) {
        return {
          ok: false,
          code: "TEACHING_MATERIAL_FORBIDDEN",
          message: "Download is not available for this material.",
        };
      }
      return {
        ok: true,
        data: {
          url: signed.data.signedUrl,
          expiresInSeconds: ACADEMIC_TEACHING_MATERIALS_SIGNED_URL_TTL_SECONDS,
        },
      };
    },

    async register(
      input: AcademicTeachingMaterialUploadInput,
      fileBytes: Uint8Array,
    ): Promise<TeachingMaterialsMutationResult<{ id: string }>> {
      const issues = validateAcademicTeachingMaterialUploadInput(input);
      if (issues.length > 0) {
        return {
          ok: false,
          code: "TEACHING_MATERIAL_VALIDATION",
          message: issues[0]?.message ?? "Teaching material upload input is invalid.",
        };
      }
      if (fileBytes.byteLength !== input.byteSize) {
        return {
          ok: false,
          code: "TEACHING_MATERIAL_VALIDATION",
          message: "Uploaded file size does not match the declared size.",
        };
      }

      // Authz: assignment IDs must be among the caller's ACTIVE faculty assignments.
      const own = await getFacultyAssignmentsFromSession();
      const ownIds = new Set(own.map((row) => row.id));
      for (const assignmentId of input.assignmentIds) {
        if (!ownIds.has(assignmentId)) {
          return {
            ok: false,
            code: "TEACHING_MATERIAL_FORBIDDEN",
            message: "You can only distribute materials to your active teaching assignments.",
          };
        }
      }

      const supabase = await createAuthenticatedServerClient();
      const institutionId = await resolveInstitutionId(supabase);
      if (!institutionId) {
        return {
          ok: false,
          code: "TEACHING_MATERIAL_FORBIDDEN",
          message: "You do not have permission to perform this teaching materials action.",
        };
      }

      const { data: facultyProfileId, error: facultyProfileError } = await supabase.rpc(
        "current_faculty_profile_id",
      );
      if (facultyProfileError || !facultyProfileId) {
        return {
          ok: false,
          code: "TEACHING_MATERIAL_FORBIDDEN",
          message: "Active faculty profile is required to upload teaching materials.",
        };
      }

      const materialId = randomUUID();
      const storagePath = buildTeachingStoragePath({
        institutionId,
        facultyProfileId: String(facultyProfileId),
        materialId,
        fileName: input.fileName,
      });

      const uploaded = await supabase.storage
        .from(ACADEMIC_TEACHING_MATERIALS_BUCKET)
        .upload(storagePath, fileBytes, {
          contentType: input.mimeType,
          upsert: false,
        });
      if (uploaded.error) {
        return {
          ok: false,
          code: "TEACHING_MATERIAL_VALIDATION",
          message: "File could not be stored. Check type, size, and permissions.",
        };
      }

      const { data, error } = await supabase.rpc("register_academic_teaching_material", {
        p_id: materialId,
        p_title: input.title,
        p_description: input.description ?? null,
        p_category: input.category,
        p_subject_id: input.subjectId,
        p_programme_id: input.programmeId,
        p_batch_id: input.batchId,
        p_semester_id: input.semesterId,
        p_assignment_ids: input.assignmentIds,
        p_storage_path: storagePath,
        p_original_file_name: input.fileName,
        p_mime_type: input.mimeType,
        p_file_size_bytes: input.byteSize,
        p_publish: input.publish,
      });

      if (error) {
        await supabase.storage
          .from(ACADEMIC_TEACHING_MATERIALS_BUCKET)
          .remove([storagePath])
          .catch(() => undefined);
        return mapTeachingMaterialsDbError(error);
      }

      return { ok: true, data: { id: String(data ?? materialId) } };
    },

    async updateDraft(
      input: AcademicTeachingMaterialDraftUpdateInput,
    ): Promise<TeachingMaterialsMutationResult<{ id: string }>> {
      const issues = validateAcademicTeachingMaterialDraftUpdate(input);
      if (issues.length > 0) {
        return {
          ok: false,
          code: "TEACHING_MATERIAL_VALIDATION",
          message: issues[0]?.message ?? "Teaching material draft update is invalid.",
        };
      }
      if (input.assignmentIds?.length) {
        const own = await getFacultyAssignmentsFromSession();
        const ownIds = new Set(own.map((row) => row.id));
        for (const assignmentId of input.assignmentIds) {
          if (!ownIds.has(assignmentId)) {
            return {
              ok: false,
              code: "TEACHING_MATERIAL_FORBIDDEN",
              message: "You can only distribute materials to your active teaching assignments.",
            };
          }
        }
      }

      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase.rpc("update_academic_teaching_material_draft", {
        p_id: input.materialId,
        p_title: input.title,
        p_description: input.description ?? null,
        p_category: input.category,
        p_assignment_ids: input.assignmentIds ?? null,
      });
      if (error) return mapTeachingMaterialsDbError(error);
      return { ok: true, data: { id: String(data ?? input.materialId) } };
    },

    async publish(materialId: string): Promise<TeachingMaterialsMutationResult<{ id: string }>> {
      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase.rpc("publish_academic_teaching_material", {
        p_id: materialId,
      });
      if (error) return mapTeachingMaterialsDbError(error);
      return { ok: true, data: { id: String(data ?? materialId) } };
    },

    async unpublish(materialId: string): Promise<TeachingMaterialsMutationResult<{ id: string }>> {
      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase.rpc("unpublish_academic_teaching_material", {
        p_id: materialId,
      });
      if (error) return mapTeachingMaterialsDbError(error);
      return { ok: true, data: { id: String(data ?? materialId) } };
    },

    async archive(materialId: string): Promise<TeachingMaterialsMutationResult<{ id: string }>> {
      const supabase = await createAuthenticatedServerClient();
      const { data, error } = await supabase.rpc("archive_academic_teaching_material", {
        p_id: materialId,
      });
      if (error) return mapTeachingMaterialsDbError(error);
      return { ok: true, data: { id: String(data ?? materialId) } };
    },
  };
}

export type AcademicTeachingMaterialsService = ReturnType<
  typeof getAcademicTeachingMaterialsService
>;

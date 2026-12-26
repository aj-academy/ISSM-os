import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePeople } from "@/server/authz/people";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { sanitizeImportRaw } from "@/lib/imports/sanitize";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import {
  excludeHiddenIds,
  loadCampusHiddenAcademicSetupIds,
} from "@/server/services/academic-masters/campus-visibility";
import { parseImportFile } from "@/server/services/imports/parse-file";
import {
  validateFacultyImportRow,
  validateStudentImportRow,
  type MasterLookup,
} from "@/server/services/imports/validate";
import type { ImportJobType } from "@/types/people";

export async function createImportPreview(type: ImportJobType, file: File) {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const rows = await parseImportFile(file);
  if (rows.length === 0) {
    throw new AppError("VALIDATION_ERROR", "The file has no data rows.");
  }

  const supabase = await createAuthenticatedServerClient();
  let actorCampusId: string | null = null;
  try {
    actorCampusId = await resolveActorCampusIdForSession(session);
  } catch {
    actorCampusId = null;
  }
  const lookup =
    type === "STUDENT"
      ? await loadMasterLookup(session.user.institution_id, actorCampusId, rows)
      : emptyLookup();
  const seenA = new Set<string>();
  const seenB = new Set<string>();
  const validated = rows.map((row, index) => {
    const result =
      type === "STUDENT"
        ? validateStudentImportRow(row, lookup, seenA, seenB)
        : validateFacultyImportRow(row, seenA, seenB);
    return {
      row_number: index + 2,
      raw_payload: sanitizeImportRaw(row),
      normalized_payload: {
        identity: result.identity,
        pendingAcademicMapping: result.pendingAcademicMapping,
      },
      status: result.status,
      errors: result.errors,
    };
  });

  const validRows = validated.filter((row) => row.status === "VALID").length;
  const { data: job, error } = await supabase
    .from("import_jobs")
    .insert({
      institution_id: session.user.institution_id,
      type,
      status: "PREVIEWED",
      source_filename: file.name,
      total_rows: validated.length,
      valid_rows: validRows,
      invalid_rows: validated.length - validRows,
      created_by: session.user.id,
    })
    .select("*")
    .single();
  if (error || !job) {
    logger.error("Import job create failed", { code: error?.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const rowPayloads = validated.map((row) => ({
    job_id: job.id,
    row_number: row.row_number,
    raw_payload: row.raw_payload,
    normalized_payload: row.normalized_payload,
    status: row.status,
    errors: row.errors,
  }));
  const INSERT_CHUNK_SIZE = 500;
  for (let i = 0; i < rowPayloads.length; i += INSERT_CHUNK_SIZE) {
    const { error: rowError } = await supabase
      .from("import_job_rows")
      .insert(rowPayloads.slice(i, i + INSERT_CHUNK_SIZE));
    if (rowError) {
      logger.error("Import rows create failed", { code: rowError.code, chunkStart: i });
      throw new AppError("INTERNAL_ERROR");
    }
  }

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "IMPORT_CREATED",
    entityType: "IMPORT_JOB",
    entityId: job.id,
    after: { type, filename: file.name, total: validated.length },
  });

  return {
    job,
    preview: validated.slice(0, 100),
  };
}

export async function listImportJobs(
  type: ImportJobType,
  options?: { page?: number; pageSize?: number },
) {
  if (!isPublicSupabaseConfigured()) {
    return { items: [], total: 0, page: 1, pageSize: 20 };
  }
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const page = Math.max(1, Number(options?.page ?? 1) || 1);
  const pageSize = Math.min(50, Math.max(5, Number(options?.pageSize ?? 20) || 20));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const { data, error, count } = await supabase
    .from("import_jobs")
    .select(
      "id, type, status, source_filename, total_rows, valid_rows, invalid_rows, imported_rows, failed_rows, skipped_rows, created_at",
      { count: "exact" },
    )
    .eq("institution_id", session.user.institution_id)
    .eq("type", type)
    .order("created_at", { ascending: false })
    .range(from, to);
  if (error) throw new AppError("INTERNAL_ERROR");
  return {
    items: data ?? [],
    total: count ?? (data ?? []).length,
    page,
    pageSize,
  };
}

export async function getImportJob(jobId: string) {
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data: job, error } = await supabase
    .from("import_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!job) throw new AppError("NOT_FOUND");
  const { data: rows } = await supabase
    .from("import_job_rows")
    .select("id, row_number, status, errors, normalized_payload")
    .eq("job_id", jobId)
    .order("row_number")
    .limit(200);
  return {
    job,
    rows: (rows ?? []).map((row) => ({
      ...row,
      errors: Array.isArray(row.errors) ? row.errors.map(String) : [],
    })),
  };
}

async function loadMasterLookup(
  institutionId: string,
  actorCampusId: string | null,
  rawRows: Array<Record<string, string>>,
): Promise<MasterLookup> {
  const supabase = await createAuthenticatedServerClient();
  let sectionsReq = supabase
    .from("sections")
    .select("id, name, batch_id, semester_id, campus_id")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .is("deleted_at", null);
  if (actorCampusId) {
    sectionsReq = sectionsReq.eq("campus_id", actorCampusId);
  }

  let batchesReq = supabase
    .from("batches")
    .select("id, name, programme_id, academic_year_id")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .is("deleted_at", null);
  if (actorCampusId) {
    batchesReq = batchesReq.eq("campus_id", actorCampusId);
  }

  let campusesReq = supabase
    .from("campuses")
    .select("id, code, name")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE");
  if (actorCampusId) {
    campusesReq = campusesReq.eq("id", actorCampusId);
  }

  const candidateRegisters = [
    ...new Set(
      rawRows
        .map((r) => (r.register_number || r.register || r.roll_number || r.roll || "").trim())
        .filter(Boolean),
    ),
  ];
  const candidateEmails = [
    ...new Set(
      rawRows
        .map((r) => (r.official_email || r.email || "").trim().toLowerCase())
        .filter(Boolean),
    ),
  ];

  async function loadExistingStudentIdentifiers() {
    const existingRegisters = new Set<string>();
    const existingEmails = new Set<string>();
    if (candidateRegisters.length === 0 && candidateEmails.length === 0) {
      return { existingRegisters, existingEmails };
    }
    const candidateRegLower = new Set(candidateRegisters.map((r) => r.toLowerCase()));
    const candidateEmailLower = new Set(candidateEmails.map((e) => e.toLowerCase()));
    const PAGE = 1000;
    for (let offset = 0; offset < 50_000; offset += PAGE) {
      const { data: pageRows } = await supabase
        .from("student_profiles")
        .select("register_number, official_email")
        .eq("institution_id", institutionId)
        .range(offset, offset + PAGE - 1);
      const batch = pageRows ?? [];
      for (const row of batch) {
        const reg = String(row.register_number ?? "").trim().toLowerCase();
        const email = String(row.official_email ?? "").trim().toLowerCase();
        if (reg && candidateRegLower.has(reg)) existingRegisters.add(reg);
        if (email && candidateEmailLower.has(email)) existingEmails.add(email);
      }
      if (batch.length < PAGE) break;
    }
    return { existingRegisters, existingEmails };
  }

  const [programmes, years, batches, semesters, sections, specializations, campuses, existingIds] =
    await Promise.all([
      supabase
        .from("programmes")
        .select("id, code, name")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .is("deleted_at", null),
      supabase
        .from("academic_years")
        .select("id, code")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .is("deleted_at", null),
      batchesReq,
      supabase
        .from("semesters")
        .select("id, name, programme_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .is("deleted_at", null),
      sectionsReq,
      supabase
        .from("specializations")
        .select("id, name, programme_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .is("deleted_at", null),
      campusesReq,
      loadExistingStudentIdentifiers(),
    ]);

  const campusMap = new Map<string, { id: string; code: string; name: string }>();
  for (const c of campuses.data ?? []) {
    const entry = { id: c.id, code: c.code, name: c.name };
    campusMap.set(c.code.trim().toLowerCase(), entry);
    campusMap.set(c.name.trim().toLowerCase(), entry);
  }

  const hidden = await loadCampusHiddenAcademicSetupIds(actorCampusId);
  const visibleProgrammes = excludeHiddenIds(programmes.data ?? [], hidden.PROGRAMME);
  const visibleYears = excludeHiddenIds(years.data ?? [], hidden.ACADEMIC_YEAR);
  const visibleSemesters = excludeHiddenIds(semesters.data ?? [], hidden.SEMESTER).filter(
    (row) => !hidden.PROGRAMME.includes(row.programme_id),
  );
  const visibleSpecializations = excludeHiddenIds(
    specializations.data ?? [],
    hidden.SPECIALIZATION,
  ).filter((row) => !hidden.PROGRAMME.includes(row.programme_id));
  const visibleBatches = (batches.data ?? []).filter(
    (row) => !hidden.PROGRAMME.includes(row.programme_id),
  );

  return {
    programmes: new Map(
      visibleProgrammes.map((row) => [
        row.code.trim().toLowerCase(),
        { id: row.id, name: row.name },
      ]),
    ),
    academicYears: new Map(
      visibleYears.map((row) => [row.code.trim().toLowerCase(), { id: row.id }]),
    ),
    batches: new Map(
      visibleBatches.map((row) => [
        `${row.programme_id}:${row.name.trim().toLowerCase()}`,
        {
          id: row.id,
          programmeId: row.programme_id,
          academicYearId: row.academic_year_id ? String(row.academic_year_id) : undefined,
        },
      ]),
    ),
    semesters: new Map(
      visibleSemesters.map((row) => [
        `${row.programme_id}:${row.name.trim().toLowerCase()}`,
        { id: row.id, programmeId: row.programme_id },
      ]),
    ),
    sections: new Map(
      (sections.data ?? []).map((row) => [
        `${row.batch_id}:${row.semester_id}:${row.name.trim().toLowerCase()}`,
        {
          id: row.id,
          batchId: row.batch_id,
          semesterId: row.semester_id,
          campusId: row.campus_id ? String(row.campus_id) : undefined,
        },
      ]),
    ),
    specializations: new Map(
      visibleSpecializations.map((row) => [
        `${row.programme_id}:${row.name.trim().toLowerCase()}`,
        { id: row.id, programmeId: row.programme_id },
      ]),
    ),
    campuses: campusMap,
    actorCampusId,
    existingRegisters: existingIds.existingRegisters,
    existingEmails: existingIds.existingEmails,
  };
}

function emptyLookup(): MasterLookup {
  return {
    programmes: new Map(),
    academicYears: new Map(),
    batches: new Map(),
    semesters: new Map(),
    sections: new Map(),
    specializations: new Map(),
  };
}

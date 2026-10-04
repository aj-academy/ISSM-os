import "server-only";

import { createHash } from "node:crypto";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import {
  matchQualification,
  mergeQualification,
  normalizeQualification,
  placementDatabaseMessage,
  reviewPlacementImportRows,
  rowFromMapping,
  type AcademicIdentity,
  type ConsolidatedStudent,
  type PlacementCampus,
  type PlacementStudentFieldKey,
} from "@/lib/placement/student-dataset";
import { parsePlacementSpreadsheet } from "@/lib/placement/student-spreadsheet";
import { requirePlacementOperator } from "@/server/authz/modules";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

const MAX_BYTES = 2_000_000;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

async function client() {
  requireConfigured();
  await requirePlacementOperator();
  return createAuthenticatedServerClient();
}

function asCampus(value: unknown): PlacementCampus | null {
  return value === "ALU" || value === "MUST" ? value : null;
}

function asNumber(value: unknown) {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asText(value: unknown) {
  return value == null || value === "" ? null : String(value);
}

export function mapDatasetRow(row: Record<string, unknown>): ConsolidatedStudent {
  return {
    studentId: String(row.studentId),
    name: String(row.name ?? ""),
    campus: asCampus(row.campus),
    year: row.year === "First Year" || row.year === "Second Year" ? row.year : null,
    specialization:
      row.specialization === "Finance" ||
      row.specialization === "Marketing" ||
      row.specialization === "HR" ||
      row.specialization === "Systems" ||
      row.specialization === "Logistics"
        ? row.specialization
        : null,
    section:
      row.section === "Alpha" ||
      row.section === "Beta" ||
      row.section === "Delta" ||
      row.section === "Gamma" ||
      row.section === "Epsilon"
        ? row.section
        : null,
    tenthPercentage: asNumber(row.tenthPercentage),
    twelfthPercentage: asNumber(row.twelfthPercentage),
    ugDegree: asText(row.ugDegree),
    ugCollege: asText(row.ugCollege),
    ugCgpa: asNumber(row.ugCgpa),
    ugPercentage: asNumber(row.ugPercentage),
    mbaSemester1: asNumber(row.mbaSemester1),
    mbaSemester2: asNumber(row.mbaSemester2),
    mbaSemester3: asNumber(row.mbaSemester3),
    mbaSemester4: asNumber(row.mbaSemester4),
  };
}

export async function listPlacementStudentDataset() {
  const supabase = await client();
  const { data, error } = await supabase.rpc("list_placement_student_dataset");
  if (error) {
    logger.error("Placement student dataset list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Student data could not be loaded.");
  }
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => mapDatasetRow(row as Record<string, unknown>));
}

export async function listPlacementAcademicIdentities(): Promise<AcademicIdentity[]> {
  const supabase = await client();
  const { data, error } = await supabase.rpc("list_placement_academic_student_identities");
  if (error) {
    logger.error("Placement academic identity list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Academic students could not be loaded.");
  }
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const record = row as Record<string, unknown>;
    const stored = asCampus(record.campus);
    return {
      studentId: String(record.student_id),
      fullName: String(record.full_name ?? ""),
      registerNumber: String(record.register_number ?? ""),
      officialEmail: String(record.official_email ?? ""),
      campus: stored,
      recordKind: record.record_kind === "placement" ? "placement" : "academic",
    };
  });
}

export async function fetchPlacementStudentsFromAcademics() {
  const supabase = await client();
  const { data, error } = await supabase.rpc("fetch_placement_students_from_academics");
  if (error) {
    logger.error("Placement academic fetch failed", { code: error.code });
    throw new AppError("FORBIDDEN", "Academic students could not be fetched.");
  }
  const payload = (data ?? {}) as { linked?: number; campus?: string | null };
  return {
    linked: Number(payload.linked ?? 0),
    campus: asCampus(payload.campus),
  };
}

export async function assignPlacementStudentCampus(studentIds: string[], campus: PlacementCampus) {
  if (campus !== "ALU" && campus !== "MUST") {
    throw new AppError("VALIDATION_ERROR", "Campus must be ALU or MUST.");
  }
  const ids = [...new Set(studentIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Select a student.");
  }
  const session = await requirePlacementOperator();
  const supabase = await createAuthenticatedServerClient();
  const patch = { campus, updated_by: session.user.id };
  const linked = await supabase
    .from("placement_student_qualifications")
    .update(patch)
    .eq("institution_id", session.user.institution_id)
    .in("student_id", ids);
  if (linked.error) {
    logger.error("Placement campus assignment failed", { code: linked.error.code });
    throw new AppError("VALIDATION_ERROR", placementDatabaseMessage(linked.error.message, "Campus could not be assigned."));
  }
  const owned = await supabase
    .from("placement_student_qualifications")
    .update(patch)
    .eq("institution_id", session.user.institution_id)
    .is("student_id", null)
    .in("id", ids);
  if (owned.error) {
    logger.error("Placement campus assignment failed", { code: owned.error.code });
    throw new AppError("VALIDATION_ERROR", placementDatabaseMessage(owned.error.message, "Campus could not be assigned."));
  }
  return { updated: ids.length };
}

export async function searchPlacementStudentsForEntry(query: string, campus: PlacementCampus) {
  const term = query.trim().toLowerCase();
  if (term.length < 2) return [];
  const identities = await listPlacementAcademicIdentities();
  return identities
    .filter((identity) => identity.campus === campus)
    .filter(
      (identity) =>
        identity.fullName.toLowerCase().includes(term) ||
        identity.registerNumber.toLowerCase().includes(term),
    )
    .slice(0, 20);
}

function qualificationRow(
  institutionId: string,
  userId: string,
  student: ConsolidatedStudent,
  provenance: "BULK_UPLOAD" | "MANUAL",
) {
  return {
    institution_id: institutionId,
    student_id: student.studentId,
    campus: student.campus,
    study_year: student.year,
    specialization: student.specialization,
    section_name: student.section,
    tenth_percentage: student.tenthPercentage,
    twelfth_percentage: student.twelfthPercentage,
    ug_degree: student.ugDegree,
    ug_college: student.ugCollege,
    ug_cgpa: student.ugCgpa,
    ug_percentage: student.ugPercentage,
    mba_semester_1: student.mbaSemester1,
    mba_semester_2: student.mbaSemester2,
    mba_semester_3: student.mbaSemester3,
    mba_semester_4: student.mbaSemester4,
    provenance,
    updated_by: userId,
    created_by: userId,
  };
}

async function saveLinked(
  studentId: string,
  input: Parameters<typeof normalizeQualification>[0],
  provenance: "BULK_UPLOAD" | "MANUAL",
) {
  const session = await requirePlacementOperator();
  const normalized = normalizeQualification(input);
  if (normalized.errors.length > 0) {
    throw new AppError("VALIDATION_ERROR", normalized.errors[0] ?? "Please check the submitted information.");
  }
  const dataset = await listPlacementStudentDataset();
  const current = dataset.find((row) => row.studentId === studentId);
  const base: ConsolidatedStudent = current ?? {
    studentId,
    name: normalized.name,
    campus: null,
    year: null,
    specialization: null,
    section: null,
    tenthPercentage: null,
    twelfthPercentage: null,
    ugDegree: null,
    ugCollege: null,
    ugCgpa: null,
    ugPercentage: null,
    mbaSemester1: null,
    mbaSemester2: null,
    mbaSemester3: null,
    mbaSemester4: null,
  };
  const merged = mergeQualification(base, normalized);
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase
    .from("placement_student_qualifications")
    .upsert(qualificationRow(session.user.institution_id, session.user.id, merged, provenance), {
      onConflict: "institution_id,student_id",
    });
  if (error) {
    logger.error("Placement qualification save failed", { code: error.code });
    throw new AppError("VALIDATION_ERROR", placementDatabaseMessage(error.message, "Student data could not be saved."));
  }
  return merged;
}

function storedQualification(
  institutionId: string,
  userId: string,
  student: ConsolidatedStudent,
  provenance: "BULK_UPLOAD" | "MANUAL",
) {
  return {
    ...qualificationRow(institutionId, userId, student, provenance),
    student_id: null,
    full_name: student.name,
  };
}

async function insertPlacementOwned(
  input: Parameters<typeof normalizeQualification>[0],
  provenance: "BULK_UPLOAD" | "MANUAL",
) {
  const session = await requirePlacementOperator();
  const normalized = normalizeQualification(input);
  if (normalized.errors.length > 0 || !normalized.campus) {
    throw new AppError("VALIDATION_ERROR", normalized.errors[0] ?? "Please check the submitted information.");
  }
  const student: ConsolidatedStudent = {
    studentId: "",
    name: normalized.name,
    campus: normalized.campus,
    year: normalized.year,
    specialization: normalized.specialization,
    section: normalized.section,
    tenthPercentage: normalized.tenthPercentage,
    twelfthPercentage: normalized.twelfthPercentage,
    ugDegree: normalized.ugDegree,
    ugCollege: normalized.ugCollege,
    ugCgpa: normalized.ugCgpa,
    ugPercentage: normalized.ugPercentage,
    mbaSemester1: normalized.mbaSemester1,
    mbaSemester2: normalized.mbaSemester2,
    mbaSemester3: normalized.mbaSemester3,
    mbaSemester4: normalized.mbaSemester4,
  };
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_student_qualifications")
    .insert(storedQualification(session.user.institution_id, session.user.id, student, provenance))
    .select("id")
    .single();
  if (error || !data) {
    logger.error("Placement student create failed", { code: error?.code });
    throw new AppError(
      "VALIDATION_ERROR",
      placementDatabaseMessage(error?.message ?? "", "Student data could not be saved."),
    );
  }
  return String(data.id);
}

async function updatePlacementOwned(
  qualificationId: string,
  input: Parameters<typeof normalizeQualification>[0],
  provenance: "BULK_UPLOAD" | "MANUAL",
) {
  const session = await requirePlacementOperator();
  const normalized = normalizeQualification(input);
  if (normalized.errors.length > 0) {
    throw new AppError("VALIDATION_ERROR", normalized.errors[0] ?? "Please check the submitted information.");
  }
  const student: ConsolidatedStudent = {
    studentId: qualificationId,
    name: normalized.name,
    campus: normalized.campus,
    year: normalized.year,
    specialization: normalized.specialization,
    section: normalized.section,
    tenthPercentage: normalized.tenthPercentage,
    twelfthPercentage: normalized.twelfthPercentage,
    ugDegree: normalized.ugDegree,
    ugCollege: normalized.ugCollege,
    ugCgpa: normalized.ugCgpa,
    ugPercentage: normalized.ugPercentage,
    mbaSemester1: normalized.mbaSemester1,
    mbaSemester2: normalized.mbaSemester2,
    mbaSemester3: normalized.mbaSemester3,
    mbaSemester4: normalized.mbaSemester4,
  };
  const row = storedQualification(session.user.institution_id, session.user.id, student, provenance);
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase
    .from("placement_student_qualifications")
    .update({
      full_name: row.full_name,
      campus: row.campus,
      study_year: row.study_year,
      specialization: row.specialization,
      section_name: row.section_name,
      tenth_percentage: row.tenth_percentage,
      twelfth_percentage: row.twelfth_percentage,
      ug_degree: row.ug_degree,
      ug_college: row.ug_college,
      ug_cgpa: row.ug_cgpa,
      ug_percentage: row.ug_percentage,
      mba_semester_1: row.mba_semester_1,
      mba_semester_2: row.mba_semester_2,
      mba_semester_3: row.mba_semester_3,
      mba_semester_4: row.mba_semester_4,
      provenance: row.provenance,
      updated_by: session.user.id,
    })
    .eq("id", qualificationId)
    .eq("institution_id", session.user.institution_id)
    .is("student_id", null);
  if (error) {
    logger.error("Placement student update failed", { code: error.code });
    throw new AppError("VALIDATION_ERROR", placementDatabaseMessage(error.message, "Student data could not be saved."));
  }
}

async function persistPlacementStudent(
  identities: AcademicIdentity[],
  fields: Parameters<typeof normalizeQualification>[0],
  provenance: "BULK_UPLOAD" | "MANUAL",
  selectedId: string | null,
) {
  const normalized = normalizeQualification(fields);
  if (normalized.errors.length > 0 || !normalized.campus) {
    return { status: "INVALID" as const, studentId: null as string | null };
  }
  if (selectedId) {
    const selected = identities.find((identity) => identity.studentId === selectedId);
    if (!selected) return { status: "NEEDS_REVIEW" as const, studentId: null as string | null };
    if (selected.recordKind === "placement") {
      await updatePlacementOwned(selected.studentId, fields, provenance);
    } else {
      await saveLinked(selected.studentId, fields, provenance);
    }
    return { status: "MATCHED" as const, studentId: selected.studentId };
  }
  const decision = matchQualification(fields, identities);
  if (decision.status === "NEEDS_REVIEW" || decision.status === "INVALID") {
    return { status: decision.status, studentId: null as string | null };
  }
  if (decision.status === "MATCHED" && decision.studentId) {
    const selected = identities.find((identity) => identity.studentId === decision.studentId);
    if (selected?.recordKind === "placement") {
      await updatePlacementOwned(selected.studentId, fields, provenance);
    } else {
      await saveLinked(decision.studentId, fields, provenance);
    }
    return { status: "MATCHED" as const, studentId: decision.studentId };
  }
  const createdId = await insertPlacementOwned(fields, provenance);
  identities.push({
    studentId: createdId,
    fullName: normalized.name,
    registerNumber: normalized.registerNumber ?? "",
    officialEmail: normalized.officialEmail ?? "",
    campus: normalized.campus,
    recordKind: "placement",
  });
  return { status: "UNMATCHED" as const, studentId: createdId };
}

export async function savePlacementStudentData(input: {
  studentId: string | null;
  fields: Parameters<typeof normalizeQualification>[0];
}) {
  const identities = await listPlacementAcademicIdentities();
  return persistPlacementStudent(identities, input.fields, "MANUAL", input.studentId);
}

export async function previewPlacementStudentImport(input: {
  fileName: string;
  bytes: Uint8Array;
  mapping: Partial<Record<PlacementStudentFieldKey, string>>;
}) {
  if (input.bytes.byteLength === 0 || input.bytes.byteLength > MAX_BYTES) {
    throw new AppError("VALIDATION_ERROR", "Upload a CSV or XLSX file under 2 MB.");
  }
  let parsed: ReturnType<typeof parsePlacementSpreadsheet>;
  try {
    parsed = parsePlacementSpreadsheet(input.fileName, input.bytes);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    throw new AppError(
      "VALIDATION_ERROR",
      code === "FORMULA"
        ? "Spreadsheet formulas are not imported."
        : "The file could not be read. Upload a CSV or XLSX file.",
    );
  }
  const identities = await listPlacementAcademicIdentities();
  const session = await requirePlacementOperator();
  const reviewed = reviewPlacementImportRows(
    parsed.rows.map((cells) => rowFromMapping(parsed.headers, cells, input.mapping)),
    identities,
  ).map((decision, index) => {
    const linked = identities.find((identity) => identity.studentId === decision.studentId);
    const academicId = linked && linked.recordKind !== "placement" ? linked.studentId : null;
    return {
      rowNumber: index + 2,
      fields: decision.fields,
      status: decision.status,
      studentId: academicId,
      errors: decision.errors,
    };
  });
  const summary = {
    total: reviewed.length,
    matched: reviewed.filter((row) => row.status === "MATCHED").length,
    unmatched: reviewed.filter((row) => row.status === "UNMATCHED").length,
    needsReview: reviewed.filter((row) => row.status === "NEEDS_REVIEW").length,
    invalid: reviewed.filter((row) => row.status === "INVALID").length,
  };
  const supabase = await createAuthenticatedServerClient();
  const kind = input.fileName.toLowerCase().endsWith(".csv") ? "CSV" : "XLSX";
  const { data: created, error } = await supabase
    .from("placement_student_imports")
    .insert({
      institution_id: session.user.institution_id,
      file_name: input.fileName.slice(0, 200),
      file_kind: kind,
      content_hash: createHash("sha256").update(input.bytes).digest("hex"),
      status: "PREVIEW",
      total_rows: summary.total,
      matched_count: summary.matched,
      unmatched_count: summary.unmatched,
      needs_review_count: summary.needsReview,
      invalid_count: summary.invalid,
      created_by: session.user.id,
    })
    .select("id")
    .single();
  if (error || !created) {
    logger.error("Placement import preview failed", { code: error?.code });
    throw new AppError("INTERNAL_ERROR", "The import preview could not be saved.");
  }
  if (reviewed.length > 0) {
    const { error: rowError } = await supabase.from("placement_student_import_rows").insert(
      reviewed.map((row) => ({
        import_id: created.id,
        institution_id: session.user.institution_id,
        row_number: row.rowNumber,
        match_status: row.status,
        student_id: row.studentId,
        payload: { fields: row.fields, errors: row.errors },
      })),
    );
    if (rowError) {
      logger.error("Placement import rows failed", { code: rowError.code });
      throw new AppError("INTERNAL_ERROR", "The import preview could not be saved.");
    }
  }
  return { importId: String(created.id), headers: parsed.headers, summary, rows: reviewed.slice(0, 100) };
}

export async function confirmPlacementStudentImport(importId: string) {
  const session = await requirePlacementOperator();
  const supabase = await createAuthenticatedServerClient();
  const { data: claimed, error } = await supabase
    .from("placement_student_imports")
    .update({ status: "IMPORTED" })
    .eq("id", importId)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "PREVIEW")
    .select("id");
  if (error) {
    throw new AppError("INTERNAL_ERROR", "Unable to complete the import. Try again.");
  }
  if (!claimed || claimed.length === 0) {
    throw new AppError("VALIDATION_ERROR", "This import has already been completed.");
  }
  try {
    const { data: stored, error: rowError } = await supabase
      .from("placement_student_import_rows")
      .select("payload")
      .eq("import_id", importId)
      .eq("institution_id", session.user.institution_id)
      .order("row_number");
    if (rowError) {
      throw new AppError("INTERNAL_ERROR", "Unable to complete the import. Try again.");
    }
    const identities = await listPlacementAcademicIdentities();
    let imported = 0;
    let attention = 0;
    for (const row of stored ?? []) {
      const payload = row.payload as { fields?: Parameters<typeof normalizeQualification>[0] };
      if (!payload?.fields) {
        attention += 1;
        continue;
      }
      try {
        const result = await persistPlacementStudent(identities, payload.fields, "BULK_UPLOAD", null);
        if (result.status === "MATCHED" || result.status === "UNMATCHED") imported += 1;
        else attention += 1;
      } catch (rowError) {
        if (rowError instanceof AppError && rowError.code === "VALIDATION_ERROR") {
          attention += 1;
          continue;
        }
        throw rowError;
      }
    }
    return { imported, attention };
  } catch (failure) {
    await supabase
      .from("placement_student_imports")
      .update({ status: "PREVIEW" })
      .eq("id", importId)
      .eq("institution_id", session.user.institution_id)
      .eq("status", "IMPORTED");
    throw failure;
  }
}

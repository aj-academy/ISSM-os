import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { subjectSyllabusInputSchema } from "@/lib/validation/subject-syllabus";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManageAcademicMasters, assertCanReadAcademicMasters } from "@/server/authz/academic-masters";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type SyllabusUnitDto = {
  unitNumber: number;
  title: string;
  topics: string[];
  teachingHours: number | null;
};

export type SubjectSyllabusDto = {
  id: string;
  subjectId: string;
  overview: string | null;
  units: SyllabusUnitDto[];
  status: string;
  updatedAt: string;
};

function parseUnits(raw: unknown): SyllabusUnitDto[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((unit, index) => {
    const row = unit as Record<string, unknown>;
    const topics = Array.isArray(row.topics)
      ? row.topics.map((topic) => String(topic)).filter(Boolean)
      : typeof row.topics === "string"
        ? String(row.topics)
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
        : [];
    return {
      unitNumber: Number(row.unitNumber ?? row.unit_number ?? index + 1),
      title: String(row.title ?? `Unit ${index + 1}`),
      topics,
      teachingHours:
        row.teachingHours == null && row.teaching_hours == null
          ? null
          : Number(row.teachingHours ?? row.teaching_hours),
    };
  });
}

export async function getSubjectSyllabus(subjectId: string): Promise<SubjectSyllabusDto | null> {
  const session = await requireActiveUser();
  assertCanReadAcademicMasters(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_subject_syllabi")
    .select("id, subject_id, overview, units, status, updated_at")
    .eq("institution_id", session.user.institution_id)
    .eq("subject_id", subjectId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (error) {
    logger.error("Syllabus load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Syllabus could not be loaded.");
  }
  if (!data) return null;
  return {
    id: data.id,
    subjectId: data.subject_id,
    overview: data.overview,
    units: parseUnits(data.units),
    status: data.status,
    updatedAt: data.updated_at,
  };
}

export async function upsertSubjectSyllabus(input: unknown): Promise<SubjectSyllabusDto> {
  const session = await requireActiveUser();
  assertCanManageAcademicMasters(session.roles);
  const parsed = subjectSyllabusInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Check the syllabus details and try again.", {
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((issue) => [issue.path.join(".") || "form", issue.message]),
      ),
    });
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: subject } = await supabase
    .from("subjects")
    .select("id, institution_id, status")
    .eq("id", parsed.data.subjectId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!subject) throw new AppError("NOT_FOUND", "Subject was not found.");

  const units = parsed.data.units.map((unit, index) => ({
    unitNumber: unit.unitNumber || index + 1,
    title: unit.title,
    topics: unit.topics,
    teachingHours: unit.teachingHours ?? null,
  }));

  const { data: existing } = await supabase
    .from("academic_subject_syllabi")
    .select("id, overview, units, status")
    .eq("institution_id", session.user.institution_id)
    .eq("subject_id", parsed.data.subjectId)
    .eq("status", "ACTIVE")
    .maybeSingle();

  if (existing) {
    const { data, error } = await supabase
      .from("academic_subject_syllabi")
      .update({
        overview: parsed.data.overview,
        units,
        updated_by: session.user.id,
      })
      .eq("id", existing.id)
      .eq("institution_id", session.user.institution_id)
      .select("id, subject_id, overview, units, status, updated_at")
      .single();
    if (error) {
      logger.error("Syllabus update failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR", "Syllabus could not be saved.");
    }
    await writeAuditLog({
      institutionId: session.user.institution_id,
      actorUserId: session.user.id,
      actorRole: "SUPER_ADMIN",
      action: "SUBJECT_SYLLABUS_UPDATED",
      entityType: "ACADEMIC_SUBJECT_SYLLABUS",
      entityId: data.id,
      before: { overview: existing.overview, units: existing.units },
      after: { overview: data.overview, units: data.units },
    });
    return {
      id: data.id,
      subjectId: data.subject_id,
      overview: data.overview,
      units: parseUnits(data.units),
      status: data.status,
      updatedAt: data.updated_at,
    };
  }

  const { data, error } = await supabase
    .from("academic_subject_syllabi")
    .insert({
      institution_id: session.user.institution_id,
      subject_id: parsed.data.subjectId,
      overview: parsed.data.overview,
      units,
      status: "ACTIVE",
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("id, subject_id, overview, units, status, updated_at")
    .single();
  if (error) {
    logger.error("Syllabus create failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Syllabus could not be saved.");
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "SUBJECT_SYLLABUS_CREATED",
    entityType: "ACADEMIC_SUBJECT_SYLLABUS",
    entityId: data.id,
    after: { overview: data.overview, units: data.units },
  });
  return {
    id: data.id,
    subjectId: data.subject_id,
    overview: data.overview,
    units: parseUnits(data.units),
    status: data.status,
    updatedAt: data.updated_at,
  };
}

export async function listSyllabusStatusBySubjectIds(subjectIds: string[]) {
  if (subjectIds.length === 0) return new Map<string, boolean>();
  const session = await requireActiveUser();
  assertCanReadAcademicMasters(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_subject_syllabi")
    .select("subject_id")
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .in("subject_id", subjectIds);
  if (error) {
    logger.error("Syllabus status list failed", { code: error.code });
    return new Map<string, boolean>();
  }
  return new Map((data ?? []).map((row) => [row.subject_id as string, true]));
}

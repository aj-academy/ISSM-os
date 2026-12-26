import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { applyPendingMappingSchema, zodFieldErrors } from "@/lib/validation/academic-mapping";
import { writeAuditLog } from "@/server/audit/write-audit";
import { getActiveStudentEnrolment } from "@/server/authz/academic-access";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createInitialEnrolment } from "@/server/services/academic-mapping/enrolments";
import { sameAcademicPlacement } from "@/lib/academic/scope";
import type { PendingAcademicMapping } from "@/types/people";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

type JobRow = {
  id: string;
  job_id: string;
  status: string;
  academic_mapping_status: string;
  academic_mapping_enrolment_id: string | null;
  normalized_payload: {
    identity?: { registerNumber?: string; officialEmail?: string; fullName?: string };
    pendingAcademicMapping?: PendingAcademicMapping | null;
  };
};

export async function listPendingImportMappings() {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data: jobs } = await supabase
    .from("import_jobs")
    .select("id")
    .eq("institution_id", session.user.institution_id)
    .eq("type", "STUDENT");
  const jobIds = (jobs ?? []).map((job) => job.id);
  if (jobIds.length === 0) return [];
  const { data, error } = await supabase
    .from("import_job_rows")
    .select("id, job_id, status, academic_mapping_status, academic_mapping_enrolment_id, normalized_payload")
    .in("job_id", jobIds)
    .in("academic_mapping_status", ["NONE", "PENDING"])
    .limit(100);
  if (error) {
    logger.error("Pending mapping list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return ((data ?? []) as JobRow[]).filter((row) => {
    const mapping = row.normalized_payload?.pendingAcademicMapping;
    return Boolean(
      mapping?.programmeId && mapping.batchId && mapping.semesterId && mapping.sectionId,
    );
  });
}

export async function applyPendingImportMapping(input: unknown) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const parsed = applyPendingMappingSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: row } = await supabase
    .from("import_job_rows")
    .select("id, job_id, status, academic_mapping_status, academic_mapping_enrolment_id, normalized_payload")
    .eq("id", parsed.data.importJobRowId)
    .maybeSingle();
  if (!row) throw new AppError("NOT_FOUND", "Import row was not found.");

  if (row.academic_mapping_status === "APPLIED" && row.academic_mapping_enrolment_id) {
    return { enrolmentId: row.academic_mapping_enrolment_id, reused: true };
  }

  const mapping = (row.normalized_payload as JobRow["normalized_payload"])?.pendingAcademicMapping;
  const identity = (row.normalized_payload as JobRow["normalized_payload"])?.identity;
  if (!mapping?.programmeId || !mapping.batchId || !mapping.semesterId || !mapping.sectionId) {
    throw new AppError("VALIDATION_ERROR", "This row has no validated academic mapping.");
  }
  if (!identity?.registerNumber) {
    throw new AppError("NOT_FOUND", "Student identity is missing from the import row.");
  }

  const { data: student } = await supabase
    .from("student_profiles")
    .select("id, status")
    .eq("institution_id", session.user.institution_id)
    .ilike("register_number", identity.registerNumber)
    .maybeSingle();
  if (!student) {
    throw new AppError("NOT_FOUND", "Student profile was not found for this import row.");
  }

  const active = await getActiveStudentEnrolment(student.id);
  if (active) {
    const same = sameAcademicPlacement(
      {
        programmeId: active.programme_id,
        batchId: active.batch_id,
        semesterId: active.semester_id,
        sectionId: active.section_id,
        specializationId: active.specialization_id,
      },
      {
        programmeId: mapping.programmeId,
        batchId: mapping.batchId,
        semesterId: mapping.semesterId,
        sectionId: mapping.sectionId,
        specializationId: mapping.specializationId,
      },
    );
    if (same) {
      await markApplied(row.id, active.id);
      return { enrolmentId: active.id, reused: true };
    }
    throw new AppError("CONFLICT", "This student already has a different active enrolment.");
  }

  const enrolment = await createInitialEnrolment({
    studentProfileId: student.id,
    programmeId: mapping.programmeId,
    batchId: mapping.batchId,
    semesterId: mapping.semesterId,
    sectionId: mapping.sectionId,
    specializationId: mapping.specializationId ?? null,
    effectiveFrom: new Date().toISOString().slice(0, 10),
    changeReason: "Applied from pending import mapping",
  });
  await markApplied(row.id, enrolment.id);
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "PENDING_IMPORT_MAPPING_APPLIED",
    entityType: "IMPORT_JOB_ROW",
    entityId: row.id,
    after: { enrolment_id: enrolment.id, student_profile_id: student.id },
  });
  return { enrolmentId: enrolment.id, reused: false };
}

async function markApplied(rowId: string, enrolmentId: string) {
  const supabase = await createAuthenticatedServerClient();
  await supabase
    .from("import_job_rows")
    .update({
      academic_mapping_status: "APPLIED",
      academic_mapping_applied_at: new Date().toISOString(),
      academic_mapping_enrolment_id: enrolmentId,
    })
    .eq("id", rowId);
}

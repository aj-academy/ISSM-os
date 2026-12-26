import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePeople } from "@/server/authz/people";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { importConfirmMode } from "@/lib/imports/confirm-mode";
import { createFaculty } from "@/server/services/faculty-management/faculty";
import { createInitialEnrolment } from "@/server/services/academic-mapping/enrolments";
import { createStudent } from "@/server/services/student-management/students";
import type { PendingAcademicMapping } from "@/types/people";

const PROCESS_BATCH_SIZE = 20;
const CONFIRM_LOCK_TTL_MS = 90_000;
const activeConfirmJobs = new Map<string, number>();

async function countJobRowsByStatus(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  jobId: string,
  status: string,
): Promise<number> {
  const { count, error } = await supabase
    .from("import_job_rows")
    .select("id", { count: "exact", head: true })
    .eq("job_id", jobId)
    .eq("status", status);
  if (error) {
    logger.error("Import row status count failed", { jobId, status, code: error.code });
    throw new AppError("INTERNAL_ERROR", "Import progress could not be verified.");
  }
  return count ?? 0;
}

export async function confirmImportJob(jobId: string) {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data: job } = await supabase
    .from("import_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!job) {
    throw new AppError("NOT_FOUND");
  }
  const mode = importConfirmMode(job.status);
  if (mode === "NOOP") {
    return { ...job, remaining: 0 };
  }
  if (mode === "REJECT") {
    throw new AppError("CONFLICT", "This import cannot be confirmed in its current state.");
  }

  const lockedAt = activeConfirmJobs.get(jobId);
  if (lockedAt && Date.now() - lockedAt < CONFIRM_LOCK_TTL_MS) {
    throw new AppError("CONFLICT", "This import is already being processed. Wait a moment and retry.");
  }
  activeConfirmJobs.set(jobId, Date.now());

  try {
    if (job.status !== "IMPORTING") {
      await supabase
        .from("import_jobs")
        .update({ status: "IMPORTING" })
        .eq("id", jobId)
        .eq("institution_id", session.user.institution_id)
        .eq("status", job.status);
      await writeAuditLog({
        institutionId: session.user.institution_id,
        actorUserId: session.user.id,
        actorRole: "SUPER_ADMIN",
        action: "IMPORT_CONFIRMED",
        entityType: "IMPORT_JOB",
        entityId: jobId,
      });
    }

    const { data: rows } = await supabase
      .from("import_job_rows")
      .select("id, status, normalized_payload")
      .eq("job_id", jobId)
      .eq("status", "VALID")
      .order("row_number")
      .limit(PROCESS_BATCH_SIZE);

    for (const row of rows ?? []) {
      const payload = row.normalized_payload as {
        identity?: Record<string, unknown>;
        pendingAcademicMapping?: PendingAcademicMapping | null;
      };
      const identity = payload.identity ?? {};
      const mapping = payload.pendingAcademicMapping ?? null;
      try {
        if (job.type === "STUDENT") {
          // Bulk import creates the student profile/identity WITHOUT auto-sending invite emails.
          const created = await createStudent(identity, undefined, { skipInviteEmail: true });
          if (
            mapping?.programmeId &&
            mapping?.academicYearId &&
            mapping?.batchId &&
            mapping?.semesterId &&
            mapping?.sectionId
          ) {
            await createInitialEnrolment({
              studentProfileId: created.id,
              programmeId: mapping.programmeId,
              academicYearId: mapping.academicYearId,
              batchId: mapping.batchId,
              semesterId: mapping.semesterId,
              sectionId: mapping.sectionId,
              specializationId: mapping.specializationId ?? null,
            });
          }
        } else {
          await createFaculty(identity);
        }
        await supabase
          .from("import_job_rows")
          .update({ status: "IMPORTED" })
          .eq("id", row.id)
          .eq("status", "VALID");
      } catch (error) {
        if (error instanceof AppError && error.code === "CONFLICT") {
          await supabase
            .from("import_job_rows")
            .update({ status: "SKIPPED_DUPLICATE", errors: [error.safeMessage] })
            .eq("id", row.id)
            .eq("status", "VALID");
        } else {
          const rowMessage =
            error instanceof AppError && error.code !== "INTERNAL_ERROR"
              ? error.safeMessage
              : "Row could not be imported.";
          logger.error("Import row failed", {
            jobId,
            rowId: row.id,
            code: error instanceof AppError ? error.code : "UNKNOWN",
          });
          await supabase
            .from("import_job_rows")
            .update({ status: "FAILED", errors: [rowMessage] })
            .eq("id", row.id)
            .eq("status", "VALID");
        }
      }
    }

    const [imported, skipped, failed, remaining] = await Promise.all([
      countJobRowsByStatus(supabase, jobId, "IMPORTED"),
      countJobRowsByStatus(supabase, jobId, "SKIPPED_DUPLICATE"),
      countJobRowsByStatus(supabase, jobId, "FAILED"),
      countJobRowsByStatus(supabase, jobId, "VALID"),
    ]);
    const nextStatus = remaining > 0 ? "IMPORTING" : imported === 0 && failed > 0 ? "FAILED" : "COMPLETED";

    const { data: updated } = await supabase
      .from("import_jobs")
      .update({
        status: nextStatus,
        imported_rows: imported,
        skipped_rows: skipped,
        failed_rows: failed,
      })
      .eq("id", jobId)
      .select("*")
      .single();

    if (nextStatus !== "IMPORTING") {
      await writeAuditLog({
        institutionId: session.user.institution_id,
        actorUserId: session.user.id,
        actorRole: "SUPER_ADMIN",
        action: nextStatus === "COMPLETED" ? "IMPORT_COMPLETED" : "IMPORT_FAILED",
        entityType: "IMPORT_JOB",
        entityId: jobId,
        after: { imported, skipped, failed },
      });
    }

    return { ...updated, remaining };
  } finally {
    activeConfirmJobs.delete(jobId);
  }
}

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
import { createStudent } from "@/server/services/student-management/students";

const PROCESS_BATCH_SIZE = 20;

export async function confirmImportJob(jobId: string) {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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

  if (job.status !== "IMPORTING") {
    await supabase
      .from("import_jobs")
      .update({ status: "IMPORTING" })
      .eq("id", jobId)
      .eq("institution_id", session.user.institution_id);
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
    const identity = (row.normalized_payload as { identity?: Record<string, unknown> }).identity ?? {};
    try {
      if (job.type === "STUDENT") {
        await createStudent(identity);
      } else {
        await createFaculty(identity);
      }
      await supabase.from("import_job_rows").update({ status: "IMPORTED" }).eq("id", row.id);
    } catch (error) {
      if (error instanceof AppError && error.code === "CONFLICT") {
        await supabase
          .from("import_job_rows")
          .update({ status: "SKIPPED_DUPLICATE", errors: [error.safeMessage] })
          .eq("id", row.id);
      } else {
        logger.error("Import row failed", { jobId, rowId: row.id });
        await supabase
          .from("import_job_rows")
          .update({ status: "FAILED", errors: ["Row could not be imported."] })
          .eq("id", row.id);
      }
    }
  }

  const { data: allRows } = await supabase.from("import_job_rows").select("status").eq("job_id", jobId);
  const imported = (allRows ?? []).filter((row) => row.status === "IMPORTED").length;
  const skipped = (allRows ?? []).filter((row) => row.status === "SKIPPED_DUPLICATE").length;
  const failed = (allRows ?? []).filter((row) => row.status === "FAILED").length;
  const remaining = (allRows ?? []).filter((row) => row.status === "VALID").length;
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
}

import "server-only";

import { buildImportErrorCsv } from "@/lib/imports/error-report";
import { AppError } from "@/lib/errors/app-error";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

type NormalizedPayload = {
  identity?: {
    registerNumber?: string | null;
    employeeId?: string | null;
    fullName?: string | null;
    officialEmail?: string | null;
  };
};

export async function exportImportErrorsCsv(jobId: string) {
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data: job, error: jobError } = await supabase
    .from("import_jobs")
    .select("id, type")
    .eq("id", jobId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (jobError) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!job) {
    throw new AppError("NOT_FOUND");
  }

  const { data: rows, error } = await supabase
    .from("import_job_rows")
    .select("row_number, status, errors, normalized_payload")
    .eq("job_id", jobId)
    .in("status", ["INVALID", "FAILED", "SKIPPED_DUPLICATE"])
    .order("row_number");
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }

  return {
    filename: `import-errors-${String(job.type).toLowerCase()}-${String(job.id).slice(0, 8)}.csv`,
    csv: buildImportErrorCsv(
      (rows ?? []).map((row) => {
        const identity = (row.normalized_payload as NormalizedPayload | null)?.identity ?? {};
        return {
          rowNumber: Number(row.row_number),
          status: String(row.status),
          identifier: identity.registerNumber ?? identity.employeeId ?? "",
          name: identity.fullName ?? "",
          email: identity.officialEmail ?? "",
          errors: Array.isArray(row.errors) ? row.errors.map(String) : [],
        };
      }),
    ),
  };
}

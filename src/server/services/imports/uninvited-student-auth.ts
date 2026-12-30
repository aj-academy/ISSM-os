import "server-only";

import { isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { escapeLikePattern } from "@/lib/search";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

/** Service-role-only Auth metadata marking an identity this workflow created. */
export const STUDENT_IMPORT_PROVISIONING_SOURCE = "STUDENT_BULK_IMPORT";

/** Supabase Auth throttling or a network/5xx fault: safe to retry with backoff. */
function isTransientAuthError(error: { status?: number; name?: string; message?: string } | null) {
  if (!error) return true;
  if (error.status === 429 || (error.status ?? 0) >= 500) return true;
  return /retryable|timeout|fetch failed|network|abort/i.test(`${error.name ?? ""} ${error.message ?? ""}`);
}

/**
 * Bulk Student Import ONLY: creates an unconfirmed Auth user without sending
 * an invitation email, so Admins can review imported students and dispatch
 * invitations explicitly in controlled batches.
 * Kept separate from user-provisioning/provision.ts to preserve its strict
 * fail-closed invite-only invariant.
 *
 * `created` is true only when this call created the Auth user. An account that
 * already existed is never reported as created, so callers must verify it.
 */
export async function createUninvitedStudentAuthUser(input: {
  email: string;
  fullName: string;
  institutionId: string;
}): Promise<{ id: string; email: string; created: boolean }> {
  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Student provisioning requires a configured Supabase service role.",
    );
  }
  const normalized = input.email.trim().toLowerCase();
  const service = createServiceRoleClient({ requestTimeoutMs: 25_000 });

  // Check if public.users already exists for this institution + email
  const { data: existingApp } = await service
    .from("users")
    .select("id, email")
    .eq("institution_id", input.institutionId)
    .ilike("email", escapeLikePattern(normalized))
    .maybeSingle();
  if (existingApp?.id) {
    return {
      id: String(existingApp.id),
      email: String(existingApp.email ?? normalized),
      created: false,
    };
  }

  const { data: created, error: createError } = await service.auth.admin.createUser({
    email: normalized,
    email_confirm: false,
    user_metadata: { full_name: input.fullName },
    app_metadata: {
      issm_provisioning_source: STUDENT_IMPORT_PROVISIONING_SOURCE,
      issm_provisioning_institution_id: input.institutionId,
    },
  });
  if (createError || !created?.user) {
    logger.error("Uninvited student auth create failed", {
      code: createError?.code ?? "create",
    });
    if (createError?.code === "email_exists") {
      throw new AppError(
        "CONFLICT",
        "A login account already exists for this email but has no matching ISSM user record. An administrator must review that account before this student can be imported.",
        { fieldErrors: { officialEmail: "A login account already exists for this email." } },
      );
    }
    throw new AppError("INTERNAL_ERROR", "Student account could not be initialized.", {
      fieldErrors: {
        failureCode: isTransientAuthError(createError) ? "AUTH_CREATE_TRANSIENT" : "AUTH_CREATE_FAILED",
      },
    });
  }

  const userId = created.user.id;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const { data: appRow } = await service
      .from("users")
      .select("id")
      .eq("id", userId)
      .maybeSingle();
    if (appRow?.id) {
      return { id: userId, email: normalized, created: true };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  throw new AppError(
    "INTERNAL_ERROR",
    "AUTH_USER_SYNC_PENDING: Auth user exists but the application user record is not ready yet. Retry shortly.",
  );
}

/**
 * True only for an account a Student Import created and never finished.
 *
 * Callers must already have verified there is no profile, role, module, campus or
 * staff link. This adds two independent proofs:
 *  1. Nobody has ever used or been offered the account: never confirmed, signed in,
 *     invited, or sent a confirmation or recovery email.
 *  2. A Student Import created it: either the service-role-only metadata stamp, or
 *     (for accounts created before that stamp existed) an import row with the same
 *     email and name, in a job that was running at the moment the account was created.
 *     An email match alone, or a file that was only previewed, is never enough.
 * Any lookup failure returns false, so the account stays blocked.
 */
export async function isUnfinishedStudentImportIdentity(
  service: ServiceClient,
  input: { userId: string; email: string; institutionId: string },
): Promise<boolean> {
  const { data, error } = await service.auth.admin.getUserById(input.userId);
  const user = data?.user;
  if (error || !user) {
    logger.error("Unfinished import identity check failed", { code: error?.code ?? "getUserById" });
    return false;
  }
  if (String(user.email ?? "").trim().toLowerCase() !== input.email) return false;
  if (
    user.email_confirmed_at ||
    user.confirmed_at ||
    user.last_sign_in_at ||
    user.invited_at ||
    user.confirmation_sent_at ||
    user.recovery_sent_at
  ) {
    return false;
  }

  const metadata = (user.app_metadata ?? {}) as Record<string, unknown>;
  if (metadata.issm_provisioning_source) {
    return (
      metadata.issm_provisioning_source === STUDENT_IMPORT_PROVISIONING_SOURCE &&
      metadata.issm_provisioning_institution_id === input.institutionId
    );
  }

  const fullName = String((user.user_metadata as Record<string, unknown> | null)?.full_name ?? "");
  if (!fullName) return false;

  // Read under the administrator's own RLS: import rows outside their scope are not evidence.
  const authenticated = await createAuthenticatedServerClient();
  const { data: rows, error: rowsError } = await authenticated
    .from("import_job_rows")
    .select("job_id, import_jobs!inner(institution_id, type, created_at)")
    .eq("import_jobs.institution_id", input.institutionId)
    .eq("import_jobs.type", "STUDENT")
    .lte("import_jobs.created_at", user.created_at)
    .eq("normalized_payload->identity->>officialEmail", input.email)
    .eq("normalized_payload->identity->>fullName", fullName)
    .in("status", ["VALID", "SKIPPED_DUPLICATE", "FAILED"]);
  if (rowsError) {
    logger.error("Import provenance lookup failed", { code: rowsError.code });
    return false;
  }
  const jobIds = [...new Set((rows ?? []).map((row) => String(row.job_id)))];
  if (jobIds.length === 0) return false;
  return wasImportRunningAt(service, input.institutionId, jobIds, Date.parse(user.created_at));
}

/**
 * True when one of these jobs had been confirmed, and had not yet finished, at that moment.
 * Uses the audit trail because a job's own `updated_at` moves on every retry.
 */
async function wasImportRunningAt(
  service: ServiceClient,
  institutionId: string,
  jobIds: string[],
  at: number,
): Promise<boolean> {
  const { data, error } = await service
    .from("audit_logs")
    .select("entity_id, action, created_at")
    .eq("institution_id", institutionId)
    .eq("entity_type", "IMPORT_JOB")
    .in("entity_id", jobIds)
    .order("created_at", { ascending: true });
  if (error) {
    logger.error("Import run history lookup failed", { code: error.code });
    return false;
  }
  return jobIds.some((jobId) => {
    const events = (data ?? []).filter((event) => event.entity_id === jobId);
    const previous = events.filter((event) => Date.parse(event.created_at) <= at).at(-1);
    const next = events.find((event) => Date.parse(event.created_at) > at);
    return (
      previous?.action === "IMPORT_CONFIRMED" &&
      /^IMPORT_(COMPLETED|FAILED)/.test(String(next?.action ?? ""))
    );
  });
}

import "server-only";

import { isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";

/**
 * Bulk Student Import ONLY: creates an unconfirmed Auth user without sending
 * an invitation email, so Admins can review imported students and dispatch
 * invitations explicitly in controlled batches.
 * Kept separate from user-provisioning/provision.ts to preserve its strict
 * fail-closed invite-only invariant.
 */
export async function createUninvitedStudentAuthUser(input: {
  email: string;
  fullName: string;
  institutionId: string;
}): Promise<{ id: string; email: string }> {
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
    .ilike("email", normalized)
    .maybeSingle();
  if (existingApp?.id) {
    return { id: String(existingApp.id), email: String(existingApp.email ?? normalized) };
  }

  const { data: created, error: createError } = await service.auth.admin.createUser({
    email: normalized,
    email_confirm: false,
    user_metadata: { full_name: input.fullName },
  });
  if (createError || !created?.user) {
    logger.error("Uninvited student auth create failed", {
      code: createError?.code ?? "create",
    });
    throw new AppError("INTERNAL_ERROR", "Student account could not be initialized.");
  }

  const userId = created.user.id;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const { data: appRow } = await service
      .from("users")
      .select("id")
      .eq("id", userId)
      .maybeSingle();
    if (appRow?.id) {
      return { id: userId, email: normalized };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  throw new AppError(
    "INTERNAL_ERROR",
    "AUTH_USER_SYNC_PENDING: Auth user exists but the application user record is not ready yet. Retry shortly.",
  );
}

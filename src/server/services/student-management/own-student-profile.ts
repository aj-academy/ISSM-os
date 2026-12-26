import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { assertOwnsStudent } from "@/server/authz/people";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { StudentProfile } from "@/types/people";

/**
 * Read-only profile for the signed-in student.
 * Kept separate from student administration so attendance does not load provisioning.
 */
export async function getOwnStudentProfile() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_profiles")
    .select("*")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (error) {
    logger.error("Own student profile failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) throw new AppError("NOT_FOUND", "Student profile was not found.");
  assertOwnsStudent(session.user.id, data.user_id);
  return data as StudentProfile;
}

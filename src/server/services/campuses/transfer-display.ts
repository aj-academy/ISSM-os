import "server-only";

import { cache } from "react";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

const NOT_ASSIGNED = "Not assigned";

type CurrentCampusRead = {
  id: string | null;
  label: string;
};

function campusDisplayLabel(name: string, code: string): string {
  const campusName = name.trim();
  const campusCode = code.trim();
  if (campusName && campusCode) return `${campusName} (${campusCode})`;
  return campusName || campusCode || NOT_ASSIGNED;
}

/**
 * Read-only current campus for display. Does not update student_profiles.
 */
const readStudentCurrentCampus = cache(async (studentProfileId: string): Promise<CurrentCampusRead> => {
  const id = studentProfileId.trim();
  if (!id || !isPublicSupabaseConfigured()) {
    return { id: null, label: NOT_ASSIGNED };
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_profiles")
    .select("current_campus_id")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    logger.error("Student current campus could not be read", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Current campus could not be loaded.");
  }

  const campusId =
    (data as { current_campus_id?: string | null } | null)?.current_campus_id ?? null;
  if (!campusId) {
    return { id: null, label: NOT_ASSIGNED };
  }

  const { data: campus, error: campusError } = await supabase
    .from("campuses")
    .select("name, code")
    .eq("id", campusId)
    .maybeSingle();

  if (campusError) {
    logger.error("Campus label could not be read", { code: campusError.code });
    throw new AppError("INTERNAL_ERROR", "Current campus could not be loaded.");
  }

  if (!campus) {
    return { id: campusId, label: NOT_ASSIGNED };
  }

  const row = campus as { name?: string | null; code?: string | null };
  return {
    id: campusId,
    label: campusDisplayLabel(String(row.name ?? ""), String(row.code ?? "")),
  };
});

export async function getStudentCurrentCampusLabel(studentProfileId: string): Promise<string> {
  return (await readStudentCurrentCampus(studentProfileId)).label;
}

export async function getStudentCurrentCampusId(
  studentProfileId: string,
): Promise<string | null> {
  return (await readStudentCurrentCampus(studentProfileId)).id;
}

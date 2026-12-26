import "server-only";

import {
  CLIENT_ACADEMIC_PROGRAMME_CODES,
  isProvenDummyProgrammeCode,
} from "@/lib/academic/client-programmes";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { setProgrammeStatus } from "@/server/services/academic-masters/write";

export type DummyProgrammeCleanupResult = {
  reviewed: Array<{ id: string; code: string; name: string; status: string }>;
  archived: Array<{ id: string; code: string; name: string }>;
  blocked: Array<{ id: string; code: string; name: string; reason: string }>;
  preserved: Array<{ id: string; code: string; name: string; reason: string }>;
  clientProgrammes: Array<{ id: string; code: string; name: string; status: string }>;
};

/** Archive only proven Academics dummy programmes when the existing archive rules allow it. */
export async function archiveProvenDummyProgrammes(): Promise<DummyProgrammeCleanupResult> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("programmes")
    .select("id, code, name, status")
    .eq("institution_id", session.user.institution_id)
    .order("code");
  if (error) throw new AppError("INTERNAL_ERROR");

  const reviewed = (data ?? []).map((row) => ({
    id: String(row.id),
    code: String(row.code ?? ""),
    name: String(row.name ?? ""),
    status: String(row.status ?? ""),
  }));

  const result: DummyProgrammeCleanupResult = {
    reviewed,
    archived: [],
    blocked: [],
    preserved: [],
    clientProgrammes: reviewed.filter((row) =>
      (CLIENT_ACADEMIC_PROGRAMME_CODES as readonly string[]).includes(row.code.trim().toUpperCase()),
    ),
  };

  for (const row of reviewed) {
    if (!isProvenDummyProgrammeCode(row.code)) {
      if (!(CLIENT_ACADEMIC_PROGRAMME_CODES as readonly string[]).includes(row.code.trim().toUpperCase())) {
        result.preserved.push({
          id: row.id,
          code: row.code,
          name: row.name,
          reason: "Not a proven Academics dummy programme; left unchanged.",
        });
      }
      continue;
    }
    if (row.status === "ARCHIVED") {
      result.preserved.push({
        id: row.id,
        code: row.code,
        name: row.name,
        reason: "Already archived.",
      });
      continue;
    }
    try {
      await setProgrammeStatus({ id: row.id, nextStatus: "ARCHIVED" });
      result.archived.push({ id: row.id, code: row.code, name: row.name });
    } catch (error) {
      result.blocked.push({
        id: row.id,
        code: row.code,
        name: row.name,
        reason: error instanceof AppError ? error.safeMessage : "Archive blocked by existing dependencies.",
      });
    }
  }

  return result;
}

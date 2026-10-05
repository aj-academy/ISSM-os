import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { PlacementRefs } from "@/lib/academic/hierarchy";

async function maybeGet<T>(
  table: string,
  id: string | null | undefined,
  columns: string,
): Promise<T | null> {
  if (!id) return null;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.from(table).select(columns).eq("id", id).maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data as T | null) ?? null;
}

export async function loadPlacementRefs(input: {
  programmeId: string;
  batchId?: string | null;
  semesterId?: string | null;
  sectionId?: string | null;
  specializationId?: string | null;
  subjectId?: string | null;
}): Promise<PlacementRefs> {
  const [programme, batch, semester, section, specialization, subject] = await Promise.all([
    maybeGet<{ id: string; institution_id: string; status: string }>(
      "programmes",
      input.programmeId,
      "id, institution_id, status",
    ),
    maybeGet<{ id: string; institution_id: string; programme_id: string; status: string }>(
      "batches",
      input.batchId,
      "id, institution_id, programme_id, status",
    ),
    maybeGet<{
      id: string;
      institution_id: string;
      programme_id: string;
      status: string;
      sequence_no: number;
    }>("semesters", input.semesterId, "id, institution_id, programme_id, status, sequence_no"),
    maybeGet<{ id: string; institution_id: string; batch_id: string; semester_id: string; status: string }>(
      "sections",
      input.sectionId,
      "id, institution_id, batch_id, semester_id, status",
    ),
    maybeGet<{ id: string; institution_id: string; programme_id: string; status: string }>(
      "specializations",
      input.specializationId,
      "id, institution_id, programme_id, status",
    ),
    maybeGet<{
      id: string;
      institution_id: string;
      programme_id: string;
      semester_id: string | null;
      status: string;
    }>("subjects", input.subjectId, "id, institution_id, programme_id, semester_id, status"),
  ]);

  return { programme, batch, semester, section, specialization, subject };
}

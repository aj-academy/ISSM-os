import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  applyHiddenIdExclusion,
  excludeHiddenIds,
} from "@/lib/academic/campus-setup-visibility";

export { applyHiddenIdExclusion, excludeHiddenIds };

export const SHARED_ACADEMIC_SETUP_ENTITIES = [
  "PROGRAMME",
  "ACADEMIC_YEAR",
  "SEMESTER",
  "SUBJECT",
  "SPECIALIZATION",
] as const;

export type SharedAcademicSetupEntity = (typeof SHARED_ACADEMIC_SETUP_ENTITIES)[number];

export type CampusHiddenAcademicSetupIds = {
  PROGRAMME: string[];
  ACADEMIC_YEAR: string[];
  SEMESTER: string[];
  SUBJECT: string[];
  SPECIALIZATION: string[];
};

const EMPTY_HIDDEN: CampusHiddenAcademicSetupIds = {
  PROGRAMME: [],
  ACADEMIC_YEAR: [],
  SEMESTER: [],
  SUBJECT: [],
  SPECIALIZATION: [],
};

function emptyHidden(): CampusHiddenAcademicSetupIds {
  return {
    PROGRAMME: [],
    ACADEMIC_YEAR: [],
    SEMESTER: [],
    SUBJECT: [],
    SPECIALIZATION: [],
  };
}

export function isMissingCampusRemovalRelation(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /academic_setup_campus_removals/i.test(message)
  );
}

export async function loadCampusHiddenAcademicSetupIds(
  campusId: string | null | undefined,
): Promise<CampusHiddenAcademicSetupIds> {
  if (!campusId) return EMPTY_HIDDEN;
  const supabase = await createAuthenticatedServerClient();
  const hidden = emptyHidden();
  // Fetch all hidden rows: a fixed limit silently exposes deleted masters.
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("academic_setup_campus_removals")
      .select("entity, entity_id, deleted_at")
      .eq("campus_id", campusId)
      .not("deleted_at", "is", null)
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) {
      if (isMissingCampusRemovalRelation(error)) return emptyHidden();
      logger.error("Campus Academic Setup hide lookup failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR", "Campus Academic Setup visibility could not be loaded.");
    }
    for (const row of data ?? []) {
      const entity = String(row.entity ?? "") as SharedAcademicSetupEntity;
      const id = String(row.entity_id ?? "");
      if (!id || !(entity in hidden)) continue;
      hidden[entity].push(id);
    }
    if ((data ?? []).length < pageSize) break;
  }
  return hidden;
}

export async function assertSharedMasterAvailableOnCampus(input: {
  entity: SharedAcademicSetupEntity;
  id: string;
  campusId: string;
  label: string;
}): Promise<void> {
  const hidden = await loadCampusHiddenAcademicSetupIds(input.campusId);
  if (hidden[input.entity].includes(input.id)) {
    throw new AppError(
      "NOT_FOUND",
      `${input.label} is not available on the selected campus.`,
    );
  }
}

export async function isSharedMasterHiddenOnCampus(
  entity: SharedAcademicSetupEntity,
  id: string,
  campusId: string,
): Promise<boolean> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_setup_campus_removals")
    .select("deleted_at")
    .eq("campus_id", campusId)
    .eq("entity", entity)
    .eq("entity_id", id)
    .maybeSingle();
  if (error) {
    if (isMissingCampusRemovalRelation(error)) return false;
    logger.error("Campus Academic Setup hide verify failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Campus Academic Setup visibility could not be verified.");
  }
  return typeof data?.deleted_at === "string" && data.deleted_at.length > 0;
}

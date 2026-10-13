import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { historicalPlacementCampus } from "@/lib/placement/historical-campus";
import type { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

type Client = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
type SnapshotCampus = ReturnType<typeof historicalPlacementCampus>;

export function readSnapshotCampus(value: unknown): SnapshotCampus {
  return historicalPlacementCampus(value == null ? null : String(value));
}

export function driveStudentCampusKey(driveId: string, studentId: string) {
  return `${driveId}:${studentId}`;
}

async function rowsOrThrow(
  label: string,
  result: { data: unknown[] | null; error: { code?: string } | null },
) {
  if (result.error) {
    logger.error(label, { code: result.error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (result.data ?? []) as Array<Record<string, unknown>>;
}

export async function loadRegistrationSnapshotCampusById(
  supabase: Client,
  institutionId: string,
  registrationIds: string[],
) {
  const byId = new Map<string, SnapshotCampus>();
  const ids = [...new Set(registrationIds.filter(Boolean))];
  if (ids.length === 0) return byId;
  const rows = await rowsOrThrow(
    "Placement registration campus snapshot failed",
    await supabase
      .from("placement_registrations")
      .select("id, campus_code")
      .eq("institution_id", institutionId)
      .in("id", ids),
  );
  for (const row of rows) {
    byId.set(String(row.id), readSnapshotCampus(row.campus_code));
  }
  return byId;
}

export async function loadRegistrationSnapshotCampusByDriveStudent(
  supabase: Client,
  institutionId: string,
  studentIds: string[],
) {
  const byKey = new Map<string, SnapshotCampus>();
  const ids = [...new Set(studentIds.filter(Boolean))];
  if (ids.length === 0) return byKey;
  const rows = await rowsOrThrow(
    "Placement registration campus snapshot failed",
    await supabase
      .from("placement_registrations")
      .select("drive_id, student_id, campus_code")
      .eq("institution_id", institutionId)
      .in("student_id", ids),
  );
  for (const row of rows) {
    const key = driveStudentCampusKey(String(row.drive_id), String(row.student_id));
    if (byKey.has(key)) continue;
    byKey.set(key, readSnapshotCampus(row.campus_code));
  }
  return byKey;
}

export async function loadOfferSnapshotCampusById(
  supabase: Client,
  institutionId: string,
  offerIds: string[],
) {
  const byId = new Map<string, SnapshotCampus>();
  const ids = [...new Set(offerIds.filter(Boolean))];
  if (ids.length === 0) return byId;
  const rows = await rowsOrThrow(
    "Placement offer campus snapshot failed",
    await supabase
      .from("placement_offers")
      .select("id, campus_code")
      .eq("institution_id", institutionId)
      .in("id", ids),
  );
  for (const row of rows) {
    byId.set(String(row.id), readSnapshotCampus(row.campus_code));
  }
  return byId;
}

export async function loadOfferSnapshotCampusByResultId(
  supabase: Client,
  institutionId: string,
  resultIds: string[],
) {
  const byResult = new Map<string, SnapshotCampus>();
  const ids = [...new Set(resultIds.filter(Boolean))];
  if (ids.length === 0) return byResult;
  const rows = await rowsOrThrow(
    "Placement offer campus snapshot failed",
    await supabase
      .from("placement_offers")
      .select("final_selection_result_id, campus_code")
      .eq("institution_id", institutionId)
      .in("final_selection_result_id", ids),
  );
  for (const row of rows) {
    const resultId =
      row.final_selection_result_id == null ? "" : String(row.final_selection_result_id);
    if (!resultId || byResult.has(resultId)) continue;
    byResult.set(resultId, readSnapshotCampus(row.campus_code));
  }
  return byResult;
}

async function loadEarliestOfferSnapshotCampus(
  supabase: Client,
  institutionId: string,
  studentIds: string[],
) {
  const byKey = new Map<string, SnapshotCampus>();
  const ids = [...new Set(studentIds.filter(Boolean))];
  if (ids.length === 0) return byKey;
  const rows = await rowsOrThrow(
    "Placement offer campus snapshot failed",
    await supabase
      .from("placement_offers")
      .select("drive_id, student_id, campus_code, created_at")
      .eq("institution_id", institutionId)
      .in("student_id", ids)
      .order("created_at", { ascending: true }),
  );
  for (const row of rows) {
    const key = driveStudentCampusKey(String(row.drive_id), String(row.student_id));
    if (byKey.has(key)) continue;
    byKey.set(key, readSnapshotCampus(row.campus_code));
  }
  return byKey;
}

/** Child rows: registration snapshot, otherwise the earliest offer snapshot. */
export async function loadParticipationSnapshotCampus(
  supabase: Client,
  institutionId: string,
  pairs: Array<{ driveId: string; studentId: string }>,
) {
  const result = new Map<string, SnapshotCampus>();
  const studentIds = pairs.map((pair) => pair.studentId);
  const [registrations, offers] = await Promise.all([
    loadRegistrationSnapshotCampusByDriveStudent(supabase, institutionId, studentIds),
    loadEarliestOfferSnapshotCampus(supabase, institutionId, studentIds),
  ]);
  for (const pair of pairs) {
    const key = driveStudentCampusKey(pair.driveId, pair.studentId);
    result.set(key, registrations.get(key) ?? offers.get(key) ?? null);
  }
  return result;
}

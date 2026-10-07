import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { listOffset, type ListQuery } from "@/lib/pagination";
import { assertCanReadAcademicMasters } from "@/server/authz/academic-masters";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { AcademicTab, MasterOption } from "@/types/academic-masters";

export type MasterListResult<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

const TABLE_BY_TAB: Record<AcademicTab, string> = {
  programmes: "programmes",
  "academic-years": "academic_years",
  batches: "batches",
  semesters: "semesters",
  sections: "sections",
  subjects: "subjects",
  specializations: "specializations",
};

const SEARCH_COLUMNS: Record<AcademicTab, string[]> = {
  programmes: ["code", "name"],
  "academic-years": ["code", "name"],
  batches: ["name", "code"],
  semesters: ["name"],
  sections: ["name", "code"],
  subjects: ["code", "name"],
  specializations: ["name", "code"],
};

export async function listAcademicMasters<T>(tab: AcademicTab, query: ListQuery) {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }

  const session = await requireActiveUser();
  assertCanReadAcademicMasters(session.roles);

  const supabase = await createAuthenticatedServerClient();
  const table = TABLE_BY_TAB[tab];
  const from = listOffset(query);
  const to = from + query.pageSize - 1;

  let request = supabase
    .from(table)
    .select("*", { count: "exact" })
    .eq("institution_id", session.user.institution_id)
    .order("updated_at", { ascending: false })
    .range(from, to);

  if (query.status !== "ALL") {
    request = request.eq("status", query.status);
  }

  if (query.search) {
    const filters = SEARCH_COLUMNS[tab]
      .map((column) => `${column}.ilike.%${query.search.replaceAll("%", "\\%")}%`)
      .join(",");
    request = request.or(filters);
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Academic master list failed", { tab, code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  return {
    items: (data ?? []) as T[],
    total: count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  } satisfies MasterListResult<T>;
}

export async function listMasterOptions() {
  if (!isPublicSupabaseConfigured()) {
    return {
      programmes: [] as MasterOption[],
      academicYears: [] as MasterOption[],
      batches: [] as Array<MasterOption & { programmeId: string; academicYearId: string | null }>,
      semesters: [] as Array<MasterOption & { programmeId: string }>,
    };
  }

  const session = await requireActiveUser();
  assertCanReadAcademicMasters(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;

  const [programmes, years, batches, semesters] = await Promise.all([
    supabase
      .from("programmes")
      .select("id, name, code")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(200),
    supabase
      .from("academic_years")
      .select("id, name, code")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("starts_on", { ascending: false })
      .limit(200),
    supabase
      .from("batches")
      .select("id, name, programme_id, academic_year_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(200),
    supabase
      .from("semesters")
      .select("id, name, programme_id, sequence_no")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("sequence_no")
      .limit(200),
  ]);

  if (programmes.error || years.error || batches.error || semesters.error) {
    logger.error("Academic master options failed");
    throw new AppError("INTERNAL_ERROR");
  }

  return {
    programmes: (programmes.data ?? []).map((row) => ({
      id: row.id,
      label: `${row.code} — ${row.name}`,
    })),
    academicYears: (years.data ?? []).map((row) => ({
      id: row.id,
      label: `${row.code} — ${row.name}`,
    })),
    batches: (batches.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      programmeId: row.programme_id,
      academicYearId: row.academic_year_id ?? null,
    })),
    semesters: (semesters.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      programmeId: row.programme_id,
    })),
  };
}

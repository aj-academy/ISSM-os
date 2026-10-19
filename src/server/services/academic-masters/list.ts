import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { listOffset, type ListQuery } from "@/lib/pagination";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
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
    const filters = postgrestIlikeOr(SEARCH_COLUMNS[tab], query.search);
    if (filters) request = request.or(filters);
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

export type MasterOptionsPayload = {
  programmes: Array<MasterOption & { code?: string }>;
  academicYears: Array<MasterOption & { code?: string; startsOn?: string; endsOn?: string }>;
  batches: Array<
    MasterOption & { programmeId: string; academicYearId: string | null; code?: string | null }
  >;
  semesters: Array<MasterOption & { programmeId: string; sequenceNo?: number }>;
  sections: Array<
    MasterOption & { batchId: string; semesterId: string; studentCount: number }
  >;
  specializations: Array<MasterOption & { programmeId: string }>;
  syllabusSubjectIds: string[];
};

export async function listMasterOptions(): Promise<MasterOptionsPayload> {
  if (!isPublicSupabaseConfigured()) {
    return {
      programmes: [],
      academicYears: [],
      batches: [],
      semesters: [],
      sections: [],
      specializations: [],
      syllabusSubjectIds: [],
    };
  }

  const session = await requireActiveUser();
  assertCanReadAcademicMasters(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;

  const [programmes, years, batches, semesters, sections, specializations, enrolCounts, syllabusRows] =
    await Promise.all([
      supabase
        .from("programmes")
        .select("id, name, code")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .order("name")
        .limit(200),
      supabase
        .from("academic_years")
        .select("id, name, code, starts_on, ends_on")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .order("starts_on", { ascending: false })
        .limit(200),
      supabase
        .from("batches")
        .select("id, name, code, programme_id, academic_year_id")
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
      supabase
        .from("sections")
        .select("id, name, batch_id, semester_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .limit(500),
      supabase
        .from("specializations")
        .select("id, name, code, programme_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .limit(200),
      supabase
        .from("student_academic_enrolments")
        .select("section_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .limit(5000),
      supabase
        .from("academic_subject_syllabi")
        .select("subject_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .limit(2000),
    ]);

  if (programmes.error || years.error || batches.error || semesters.error) {
    logger.error("Academic master options failed");
    throw new AppError("INTERNAL_ERROR");
  }

  const studentCountBySection = new Map<string, number>();
  for (const row of enrolCounts.data ?? []) {
    const sectionId = row.section_id as string;
    studentCountBySection.set(sectionId, (studentCountBySection.get(sectionId) ?? 0) + 1);
  }
  // Syllabus table may be absent until migration is applied — treat as empty.
  const syllabusBySubject = new Set(
    syllabusRows.error ? [] : (syllabusRows.data ?? []).map((row) => row.subject_id as string),
  );

  return {
    programmes: (programmes.data ?? []).map((row) => ({
      id: row.id,
      label: `${row.code} — ${row.name}`,
      code: row.code,
    })),
    academicYears: (years.data ?? []).map((row) => ({
      id: row.id,
      label: `${row.code} — ${row.name}`,
      code: row.code,
      startsOn: row.starts_on,
      endsOn: row.ends_on,
    })),
    batches: (batches.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      code: row.code,
      programmeId: row.programme_id,
      academicYearId: row.academic_year_id ?? null,
    })),
    semesters: (semesters.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      programmeId: row.programme_id,
      sequenceNo: row.sequence_no,
    })),
    sections: (sections.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      batchId: row.batch_id,
      semesterId: row.semester_id,
      studentCount: studentCountBySection.get(row.id) ?? 0,
    })),
    specializations: (specializations.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      programmeId: row.programme_id,
    })),
    syllabusSubjectIds: [...syllabusBySubject],
  };
}

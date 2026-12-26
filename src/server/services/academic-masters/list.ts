import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { listOffset, type ListQuery } from "@/lib/pagination";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import { assertCanReadAcademicMasters } from "@/server/authz/academic-masters";
import { assertExpectedSoftDeskCampusScope } from "@/server/academics/assert-soft-desk-campus-scope";
import { requireActiveUser, type SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadSuperAdminCampusView, resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import {
  applyHiddenIdExclusion,
  excludeHiddenIds,
  loadCampusHiddenAcademicSetupIds,
} from "@/server/services/academic-masters/campus-visibility";
import { isGlobalSuperAdminRole } from "@/types/roles";
import type { AcademicTab, MasterOption } from "@/types/academic-masters";

const SHARED_TAB_ENTITY: Partial<Record<AcademicTab, keyof Awaited<ReturnType<typeof loadCampusHiddenAcademicSetupIds>>>> = {
  programmes: "PROGRAMME",
  "academic-years": "ACADEMIC_YEAR",
  semesters: "SEMESTER",
  subjects: "SUBJECT",
  specializations: "SPECIALIZATION",
};

async function resolveMasterCampusFilterId(session: SessionUser): Promise<string | null> {
  if (isGlobalSuperAdminRole(session.roles)) {
    return (await loadSuperAdminCampusView())?.selected?.id ?? null;
  }
  if (session.activeCampusIds?.length === 1) {
    return session.activeCampusIds[0] ?? null;
  }
  try {
    return await resolveActorCampusIdForSession(session);
  } catch {
    return null;
  }
}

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

export async function listAcademicMasters<T>(
  tab: AcademicTab,
  query: ListQuery,
  options?: { expectedCampusId?: unknown; session?: SessionUser },
) {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }

  const session = options?.session ?? (await requireActiveUser());
  assertCanReadAcademicMasters(session.roles);
  if (options?.expectedCampusId !== undefined && options?.expectedCampusId !== null) {
    await assertExpectedSoftDeskCampusScope(session, options.expectedCampusId);
  }

  const supabase = await createAuthenticatedServerClient();
  const table = TABLE_BY_TAB[tab];
  const from = listOffset(query);
  const to = from + query.pageSize - 1;
  const campusScopedTab = tab === "batches" || tab === "sections";
  const masterCampusId = await resolveMasterCampusFilterId(session);
  const hidden = await loadCampusHiddenAcademicSetupIds(masterCampusId);
  const sharedEntity = SHARED_TAB_ENTITY[tab];
  const hiddenIds = sharedEntity ? hidden[sharedEntity] : [];

  let request = supabase
    .from(table)
    .select("*", { count: "exact" })
    .eq("institution_id", session.user.institution_id)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .range(from, to);

  if (campusScopedTab && masterCampusId) {
    request = request.eq("campus_id", masterCampusId);
  }
  request = applyHiddenIdExclusion(request, hiddenIds);
  if (query.status !== "ALL") {
    request = request.eq("status", query.status);
  }

  if (query.search) {
    const filters = postgrestIlikeOr(SEARCH_COLUMNS[tab], query.search);
    if (filters) request = request.or(filters);
  }

  const { data, error, count } = await request;
  if (error) {
    // Past-last-page offsets return PGRST103; treat as empty window with known total when present.
    if (error.code === "PGRST103" || /range not satisfiable/i.test(error.message ?? "")) {
      let totalOut: number;
      if (typeof count === "number") {
        totalOut = count;
      } else {
        let recount = supabase
          .from(table)
          .select("id", { count: "exact", head: true })
          .eq("institution_id", session.user.institution_id)
          .is("deleted_at", null);
        if (campusScopedTab && masterCampusId) recount = recount.eq("campus_id", masterCampusId);
        recount = applyHiddenIdExclusion(recount, hiddenIds);
        if (query.status !== "ALL") recount = recount.eq("status", query.status);
        const { count: headCount } = await recount;
        totalOut = headCount ?? 0;
      }
      return {
        items: [] as T[],
        total: totalOut,
        page: query.page,
        pageSize: query.pageSize,
      } satisfies MasterListResult<T>;
    }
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

export type ListMasterOptionsFlags = {
  /**
   * When false (default for Setup list/pagination), skip scanning up to 5k
   * student_academic_enrolments rows. Section student counts belong on the
   * page list path (ids on the current page only).
   */
  includeSectionEnrolmentCounts?: boolean;
};

/**
 * Dropdown / label options for Setup.
 * List and soft-pagination paths must NOT request enrolment counts.
 */
export async function listMasterOptions(
  flags: ListMasterOptionsFlags = {},
): Promise<MasterOptionsPayload> {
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
  const includeSectionEnrolmentCounts = flags.includeSectionEnrolmentCounts === true;
  const campusId = await resolveMasterCampusFilterId(session);
  const hidden = await loadCampusHiddenAcademicSetupIds(campusId);

  const [
    programmes,
    years,
    batches,
    semesters,
    sections,
    specializations,
    enrolCounts,
    syllabusRows,
  ] = await Promise.all([
    supabase
      .from("programmes")
      .select("id, name, code")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("name")
      .limit(200),
    supabase
      .from("academic_years")
      .select("id, name, code, starts_on, ends_on")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("starts_on", { ascending: false })
      .limit(200),
    supabase
      .from("batches")
      .select("id, name, code, programme_id, academic_year_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("name")
      .limit(200),
    supabase
      .from("semesters")
      .select("id, name, programme_id, sequence_no")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("sequence_no")
      .limit(200),
    supabase
      .from("sections")
      .select("id, name, batch_id, semester_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .limit(500),
    supabase
      .from("specializations")
      .select("id, name, code, programme_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .limit(200),
    includeSectionEnrolmentCounts
      ? supabase
          .from("student_academic_enrolments")
          .select("section_id")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .limit(5000)
      : Promise.resolve({ data: [] as Array<{ section_id: string }>, error: null }),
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
    programmes: excludeHiddenIds(
      (programmes.data ?? []).map((row) => ({
        id: row.id,
        label: `${row.code} · ${row.name}`,
        code: row.code,
      })),
      hidden.PROGRAMME,
    ),
    academicYears: excludeHiddenIds(
      (years.data ?? []).map((row) => ({
        id: row.id,
        label: `${row.code} · ${row.name}`,
        code: row.code,
        startsOn: row.starts_on,
        endsOn: row.ends_on,
      })),
      hidden.ACADEMIC_YEAR,
    ),
    batches: (batches.data ?? [])
      .filter((row) => !hidden.PROGRAMME.includes(row.programme_id))
      .map((row) => ({
        id: row.id,
        label: row.name,
        code: row.code,
        programmeId: row.programme_id,
        academicYearId: row.academic_year_id ?? null,
      })),
    semesters: excludeHiddenIds(
      (semesters.data ?? []).map((row) => ({
        id: row.id,
        label: row.name,
        programmeId: row.programme_id,
        sequenceNo: row.sequence_no,
      })),
      hidden.SEMESTER,
    ).filter((row) => !hidden.PROGRAMME.includes(row.programmeId)),
    sections: (sections.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      batchId: row.batch_id,
      semesterId: row.semester_id,
      studentCount: studentCountBySection.get(row.id) ?? 0,
    })),
    specializations: excludeHiddenIds(
      (specializations.data ?? []).map((row) => ({
        id: row.id,
        label: row.name,
        programmeId: row.programme_id,
      })),
      hidden.SPECIALIZATION,
    ).filter((row) => !hidden.PROGRAMME.includes(row.programmeId)),
    syllabusSubjectIds: [...syllabusBySubject],
  };
}

/**
 * Tab-scoped display options for Setup list chrome.
 * Loads only masters needed to label the current table — never scans enrolments.
 * Create/edit dialogs that need the full option set call listMasterOptions().
 */
export async function listSetupDisplayOptions(
  tab: AcademicTab,
  options?: { session?: SessionUser },
): Promise<MasterOptionsPayload> {
  const empty: MasterOptionsPayload = {
    programmes: [],
    academicYears: [],
    batches: [],
    semesters: [],
    sections: [],
    specializations: [],
    syllabusSubjectIds: [],
  };
  if (!isPublicSupabaseConfigured()) return empty;
  if (tab === "programmes") return empty;

  const session = options?.session ?? (await requireActiveUser());
  assertCanReadAcademicMasters(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;

  const needProgrammes =
    tab === "academic-years" ||
    tab === "batches" ||
    tab === "semesters" ||
    tab === "sections" ||
    tab === "subjects" ||
    tab === "specializations";
  const needYears =
    tab === "academic-years" || tab === "batches" || tab === "semesters" || tab === "sections";
  const needBatches =
    tab === "academic-years" || tab === "batches" || tab === "semesters" || tab === "sections";
  const needSemesters = tab === "sections" || tab === "subjects";
  const needSyllabus = tab === "subjects";
  const needSpecializations = tab === "specializations";
  // Sections labels only need this-campus cohorts — avoid a second scopeSetupMasterOptions hop.
  const campusScopedBatches = tab === "sections";
  const actorCampusId = await resolveMasterCampusFilterId(session);
  const hidden = await loadCampusHiddenAcademicSetupIds(actorCampusId);

  const [programmes, years, batches, semesters, specializations, syllabusRows] = await Promise.all([
    needProgrammes
      ? supabase
          .from("programmes")
          .select("id, name, code")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .is("deleted_at", null)
          .order("name")
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
    needYears
      ? supabase
          .from("academic_years")
          .select("id, name, code, starts_on, ends_on")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .is("deleted_at", null)
          .order("starts_on", { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
    needBatches
      ? (() => {
          let request = supabase
            .from("batches")
            .select("id, name, code, programme_id, academic_year_id")
            .eq("institution_id", institutionId)
            .eq("status", "ACTIVE")
            .is("deleted_at", null)
            .order("name")
            .limit(200);
          if (campusScopedBatches && actorCampusId) request = request.eq("campus_id", actorCampusId);
          return request;
        })()
      : Promise.resolve({ data: [], error: null }),
    needSemesters
      ? supabase
          .from("semesters")
          .select("id, name, programme_id, sequence_no")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .is("deleted_at", null)
          .order("sequence_no")
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
    needSpecializations
      ? supabase
          .from("specializations")
          .select("id, name, code, programme_id")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .is("deleted_at", null)
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
    needSyllabus
      ? supabase
          .from("academic_subject_syllabi")
          .select("subject_id")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .limit(2000)
      : Promise.resolve({ data: [], error: null }),
  ]);

  // Filter chrome is enrichment — a transient timeout on one master must not blank the Setup desk.
  const optionErrors = [
    programmes.error && { part: "programmes", code: programmes.error.code },
    years.error && { part: "years", code: years.error.code },
    batches.error && { part: "batches", code: batches.error.code },
    semesters.error && { part: "semesters", code: semesters.error.code },
    specializations.error && { part: "specializations", code: specializations.error.code },
  ].filter(Boolean);
  if (optionErrors.length > 0) {
    logger.warn("Setup display options partially failed; returning available masters", {
      tab,
      errors: optionErrors,
    });
  }

  return {
    programmes: programmes.error
      ? []
      : excludeHiddenIds(
          (programmes.data ?? []).map((row) => ({
            id: row.id as string,
            label: `${row.code} · ${row.name}`,
            code: row.code as string,
          })),
          hidden.PROGRAMME,
        ),
    academicYears: years.error
      ? []
      : excludeHiddenIds(
          (years.data ?? []).map((row) => ({
            id: row.id as string,
            label: `${row.code} · ${row.name}`,
            code: row.code as string,
            startsOn: row.starts_on as string,
            endsOn: row.ends_on as string,
          })),
          hidden.ACADEMIC_YEAR,
        ),
    batches: batches.error
      ? []
      : (batches.data ?? [])
          .filter((row) => !hidden.PROGRAMME.includes(String(row.programme_id)))
          .map((row) => ({
            id: row.id as string,
            label: row.name as string,
            code: (row.code as string | null) ?? null,
            programmeId: row.programme_id as string,
            academicYearId: (row.academic_year_id as string | null) ?? null,
          })),
    semesters: semesters.error
      ? []
      : excludeHiddenIds(
          (semesters.data ?? []).map((row) => ({
            id: row.id as string,
            label: row.name as string,
            programmeId: row.programme_id as string,
            sequenceNo: row.sequence_no as number,
          })),
          hidden.SEMESTER,
        ).filter((row) => !hidden.PROGRAMME.includes(row.programmeId)),
    sections: [],
    specializations: specializations.error
      ? []
      : excludeHiddenIds(
          (specializations.data ?? []).map((row) => ({
            id: row.id as string,
            label: row.name as string,
            code: row.code as string | undefined,
            programmeId: row.programme_id as string,
          })),
          hidden.SPECIALIZATION,
        ).filter((row) => !hidden.PROGRAMME.includes(row.programmeId)),
    syllabusSubjectIds: syllabusRows.error
      ? []
      : (syllabusRows.data ?? []).map((row) => row.subject_id as string),
  };
}

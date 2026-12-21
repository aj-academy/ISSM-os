import "server-only";

import { isProvenDummyProgrammeCode } from "@/lib/academic/client-programmes";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { SCHEDULING_READ_PAGE_CAP, shouldContinueBoundedRead } from "@/lib/academic-scheduling";
import { MAX_PAGE_SIZE } from "@/lib/pagination";
import { requireMappingManager } from "@/server/authz/academic-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listFacultyMappingOptions } from "@/server/services/academic-mapping/faculty-selector";
import { resolveActorCampusId } from "@/server/services/campuses/access";
import {
  excludeHiddenIds,
  loadCampusHiddenAcademicSetupIds,
} from "@/server/services/academic-masters/campus-visibility";
import type { MasterOption } from "@/types/academic-masters";

type SelectOptionsMode = "full" | "reportFilters";

async function loadAcademicSelectOptionsInternal(
  campusIdOverride: string | null | undefined,
  mode: SelectOptionsMode,
) {
  if (!isPublicSupabaseConfigured()) {
    return emptyOptions();
  }
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const campusId = campusIdOverride?.trim() || (await resolveActorCampusId());
  const needSubjects = mode === "full";
  const [programmes, years, batches, semesters, sections, subjects, specializations, faculty] =
    await Promise.all([
      supabase.from("programmes").select("id, name, code").eq("institution_id", institutionId).eq("status", "ACTIVE").is("deleted_at", null).order("name").limit(200),
      supabase.from("academic_years").select("id, name, code").eq("institution_id", institutionId).eq("status", "ACTIVE").is("deleted_at", null).order("starts_on", { ascending: false }).limit(200),
      supabase.from("batches").select("id, name, programme_id, academic_year_id, campus_id").eq("institution_id", institutionId).eq("campus_id", campusId).eq("status", "ACTIVE").is("deleted_at", null).order("name").limit(200),
      supabase.from("semesters").select("id, name, programme_id, sequence_no").eq("institution_id", institutionId).eq("status", "ACTIVE").is("deleted_at", null).order("sequence_no").limit(200),
      supabase.from("sections").select("id, name, batch_id, semester_id, campus_id").eq("institution_id", institutionId).eq("campus_id", campusId).eq("status", "ACTIVE").is("deleted_at", null).order("name").limit(400),
      needSubjects
        ? supabase.from("subjects").select("id, name, code, programme_id, semester_id").eq("institution_id", institutionId).eq("status", "ACTIVE").is("deleted_at", null).order("name").limit(400)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string; code: string; programme_id: string; semester_id: string | null }>, error: null }),
      needSubjects
        ? supabase.from("specializations").select("id, name, programme_id").eq("institution_id", institutionId).eq("status", "ACTIVE").is("deleted_at", null).order("name").limit(200)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string; programme_id: string }>, error: null }),
      needSubjects ? listFacultyMappingOptions(campusId) : Promise.resolve([]),
    ]);

  if (
    programmes.error ||
    years.error ||
    batches.error ||
    semesters.error ||
    sections.error ||
    subjects.error ||
    specializations.error
  ) {
    throw new AppError("INTERNAL_ERROR");
  }

  const hidden = await loadCampusHiddenAcademicSetupIds(campusId);
  const allActiveProgrammes = excludeHiddenIds(
    (programmes.data ?? []).filter(
      (row) => !isProvenDummyProgrammeCode(String(row.code ?? "")),
    ),
    hidden.PROGRAMME,
  );
  const campusBatchRows = batches.data ?? [];
  const campusProgrammeIds = new Set(campusBatchRows.map((row) => row.programme_id as string));
  // Scope operational workflows (Timetable, Assignments, Assessments) to programmes active on the
  // actor's campus when that campus already has batches, while falling back if none exist yet.
  const scopedProgrammes =
    campusProgrammeIds.size > 0
      ? allActiveProgrammes.filter((row) => campusProgrammeIds.has(row.id))
      : allActiveProgrammes;
  const activeProgrammes = scopedProgrammes.length > 0 ? scopedProgrammes : allActiveProgrammes;
  const activeProgrammeIds = new Set(activeProgrammes.map((row) => row.id));
  const batchYearById = new Map(
    campusBatchRows.map((row) => [row.id, row.academic_year_id as string | null]),
  );
  const batchProgrammeById = new Map(
    campusBatchRows.map((row) => [row.id, row.programme_id as string]),
  );

  return {
    campusId,
    programmes: activeProgrammes.map((row) => ({ id: row.id, label: `${row.code} — ${row.name}` })),
    academicYears: excludeHiddenIds(
      (years.data ?? []).map((row) => ({
        id: row.id,
        label: `${row.code} — ${row.name}`,
      })),
      hidden.ACADEMIC_YEAR,
    ),
    batches: campusBatchRows
      .filter((row) => activeProgrammeIds.has(row.programme_id))
      .map((row) => ({
        id: row.id,
        label: row.name,
        programmeId: row.programme_id,
        academicYearId: row.academic_year_id ?? null,
      })),
    semesters: excludeHiddenIds(
      (semesters.data ?? [])
        .filter((row) => activeProgrammeIds.has(row.programme_id))
        .map((row) => ({
          id: row.id,
          label: row.name,
          programmeId: row.programme_id,
          sequenceNo: Number(row.sequence_no ?? 0),
        })),
      hidden.SEMESTER,
    ),
    sections: (sections.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      batchId: row.batch_id,
      semesterId: row.semester_id,
      campusId: row.campus_id,
      academicYearId: batchYearById.get(row.batch_id) ?? null,
      programmeId: batchProgrammeById.get(row.batch_id) ?? undefined,
    })),
    subjects: excludeHiddenIds(
      (subjects.data ?? [])
        .filter((row) => activeProgrammeIds.has(row.programme_id))
        .map((row) => ({
          id: row.id,
          label: `${row.code} — ${row.name}`,
          programmeId: row.programme_id,
          semesterId: row.semester_id,
        })),
      hidden.SUBJECT,
    ),
    specializations: excludeHiddenIds(
      (specializations.data ?? [])
        .filter((row) => activeProgrammeIds.has(row.programme_id))
        .map((row) => ({
          id: row.id,
          label: row.name,
          programmeId: row.programme_id,
        })),
      hidden.SPECIALIZATION,
    ),
    faculty: faculty.map((row) => ({
      id: row.facultyProfileId,
      label: `${row.employeeId} — ${row.fullName}`,
    })) as MasterOption[],
  };
}

export async function listAcademicSelectOptions(campusIdOverride?: string | null) {
  return loadAcademicSelectOptionsInternal(campusIdOverride, "full");
}

/** Reports hub export filters only — skips subjects, specializations, and faculty RPC. */
export async function listAcademicReportFilterOptions(campusIdOverride?: string | null) {
  return loadAcademicSelectOptionsInternal(campusIdOverride, "reportFilters");
}

const SUBJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Subjects for one programme and semester, including programme-wide subjects. Bounded pages. */
export async function listSubjectsForSchedulingClass(programmeId: string, semesterId: string) {
  if (!isPublicSupabaseConfigured() || !SUBJECT_ID.test(programmeId) || !SUBJECT_ID.test(semesterId)) {
    return { subjects: [] as Array<{ id: string; label: string; programmeId: string; semesterId: string | null }>, truncated: false };
  }
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const campusId = await resolveActorCampusId();
  const hidden = await loadCampusHiddenAcademicSetupIds(campusId);
  if (hidden.PROGRAMME.includes(programmeId) || hidden.SEMESTER.includes(semesterId)) {
    return { subjects: [], truncated: false };
  }
  const subjects: Array<{ id: string; label: string; programmeId: string; semesterId: string | null }> = [];
  let truncated = false;
  for (let page = 1; page <= SCHEDULING_READ_PAGE_CAP; page += 1) {
    const from = (page - 1) * MAX_PAGE_SIZE;
    const { data, error } = await supabase
      .from("subjects")
      .select("id, name, code, programme_id, semester_id")
      .eq("institution_id", session.user.institution_id)
      .eq("programme_id", programmeId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .or(`semester_id.eq.${semesterId},semester_id.is.null`)
      .order("name", { ascending: true })
      .range(from, from + MAX_PAGE_SIZE - 1);
    if (error) throw new AppError("INTERNAL_ERROR");
    for (const row of data ?? []) {
      if (hidden.SUBJECT.includes(row.id)) continue;
      subjects.push({
        id: row.id,
        label: `${row.code} — ${row.name}`,
        programmeId: row.programme_id,
        semesterId: row.semester_id,
      });
    }
    const decision = shouldContinueBoundedRead({
      page,
      pageCap: SCHEDULING_READ_PAGE_CAP,
      pageCount: data?.length ?? 0,
      pageSize: MAX_PAGE_SIZE,
      loaded: subjects.length,
      total: null,
    });
    truncated = decision.truncated;
    if (!decision.continue) break;
  }
  return { subjects, truncated };
}

function emptyOptions() {
  return {
    campusId: null as string | null,
    programmes: [] as MasterOption[],
    academicYears: [] as MasterOption[],
    batches: [] as Array<MasterOption & { programmeId: string; academicYearId: string | null }>,
    semesters: [] as Array<MasterOption & { programmeId: string; sequenceNo: number }>,
    sections: [] as Array<
      MasterOption & {
        batchId: string;
        semesterId: string;
        campusId?: string;
        academicYearId: string | null;
        programmeId?: string;
      }
    >,
    subjects: [] as Array<MasterOption & { programmeId: string; semesterId: string | null }>,
    specializations: [] as Array<MasterOption & { programmeId: string }>,
    faculty: [] as MasterOption[],
  };
}

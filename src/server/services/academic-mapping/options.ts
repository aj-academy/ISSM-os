import "server-only";

import { isProvenDummyProgrammeCode } from "@/lib/academic/client-programmes";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireMappingManager } from "@/server/authz/academic-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listFacultyMappingOptions } from "@/server/services/academic-mapping/faculty-selector";
import { resolveActorCampusId } from "@/server/services/campuses/access";
import type { MasterOption } from "@/types/academic-masters";

export async function listAcademicSelectOptions() {
  if (!isPublicSupabaseConfigured()) {
    return emptyOptions();
  }
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const campusId = await resolveActorCampusId();
  const [programmes, years, batches, semesters, sections, subjects, specializations, faculty] =
    await Promise.all([
      supabase.from("programmes").select("id, name, code").eq("institution_id", institutionId).eq("status", "ACTIVE").order("name").limit(200),
      supabase.from("academic_years").select("id, name, code").eq("institution_id", institutionId).eq("status", "ACTIVE").order("starts_on", { ascending: false }).limit(200),
      supabase.from("batches").select("id, name, programme_id, academic_year_id, campus_id").eq("institution_id", institutionId).eq("campus_id", campusId).eq("status", "ACTIVE").order("name").limit(200),
      supabase.from("semesters").select("id, name, programme_id, sequence_no").eq("institution_id", institutionId).eq("status", "ACTIVE").order("sequence_no").limit(200),
      supabase.from("sections").select("id, name, batch_id, semester_id, campus_id").eq("institution_id", institutionId).eq("campus_id", campusId).eq("status", "ACTIVE").order("name").limit(400),
      supabase.from("subjects").select("id, name, code, programme_id, semester_id").eq("institution_id", institutionId).eq("status", "ACTIVE").order("name").limit(400),
      supabase.from("specializations").select("id, name, programme_id").eq("institution_id", institutionId).eq("status", "ACTIVE").order("name").limit(200),
      listFacultyMappingOptions(),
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

  const activeProgrammes = (programmes.data ?? []).filter(
    (row) => !isProvenDummyProgrammeCode(String(row.code ?? "")),
  );
  const activeProgrammeIds = new Set(activeProgrammes.map((row) => row.id));
  const batchYearById = new Map(
    (batches.data ?? []).map((row) => [row.id, row.academic_year_id as string | null]),
  );

  return {
    programmes: activeProgrammes.map((row) => ({ id: row.id, label: `${row.code} — ${row.name}` })),
    academicYears: (years.data ?? []).map((row) => ({
      id: row.id,
      label: `${row.code} — ${row.name}`,
    })),
    batches: (batches.data ?? [])
      .filter((row) => activeProgrammeIds.has(row.programme_id))
      .map((row) => ({
        id: row.id,
        label: row.name,
        programmeId: row.programme_id,
        academicYearId: row.academic_year_id ?? null,
      })),
    semesters: (semesters.data ?? [])
      .filter((row) => activeProgrammeIds.has(row.programme_id))
      .map((row) => ({
        id: row.id,
        label: row.name,
        programmeId: row.programme_id,
        sequenceNo: Number(row.sequence_no ?? 0),
      })),
    sections: (sections.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      batchId: row.batch_id,
      semesterId: row.semester_id,
      academicYearId: batchYearById.get(row.batch_id) ?? null,
    })),
    subjects: (subjects.data ?? [])
      .filter((row) => activeProgrammeIds.has(row.programme_id))
      .map((row) => ({
        id: row.id,
        label: `${row.code} — ${row.name}`,
        programmeId: row.programme_id,
        semesterId: row.semester_id,
      })),
    specializations: (specializations.data ?? [])
      .filter((row) => activeProgrammeIds.has(row.programme_id))
      .map((row) => ({
        id: row.id,
        label: row.name,
        programmeId: row.programme_id,
      })),
    faculty: faculty.map((row) => ({
      id: row.facultyProfileId,
      label: `${row.employeeId} — ${row.fullName}`,
    })) as MasterOption[],
  };
}

function emptyOptions() {
  return {
    programmes: [] as MasterOption[],
    academicYears: [] as MasterOption[],
    batches: [] as Array<MasterOption & { programmeId: string; academicYearId: string | null }>,
    semesters: [] as Array<MasterOption & { programmeId: string; sequenceNo: number }>,
    sections: [] as Array<
      MasterOption & { batchId: string; semesterId: string; academicYearId: string | null }
    >,
    subjects: [] as Array<MasterOption & { programmeId: string; semesterId: string | null }>,
    specializations: [] as Array<MasterOption & { programmeId: string }>,
    faculty: [] as MasterOption[],
  };
}

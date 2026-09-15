import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireMappingManager } from "@/server/authz/academic-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listFacultyMappingOptions } from "@/server/services/academic-mapping/faculty-selector";
import type { MasterOption } from "@/types/academic-masters";

export async function listAcademicSelectOptions() {
  if (!isPublicSupabaseConfigured()) {
    return emptyOptions();
  }
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const [programmes, batches, semesters, sections, subjects, specializations, faculty] =
    await Promise.all([
      supabase.from("programmes").select("id, name, code").eq("institution_id", institutionId).eq("status", "ACTIVE").order("name").limit(200),
      supabase.from("batches").select("id, name, programme_id").eq("institution_id", institutionId).eq("status", "ACTIVE").order("name").limit(200),
      supabase.from("semesters").select("id, name, programme_id").eq("institution_id", institutionId).eq("status", "ACTIVE").order("sequence_no").limit(200),
      supabase.from("sections").select("id, name, batch_id, semester_id").eq("institution_id", institutionId).eq("status", "ACTIVE").order("name").limit(400),
      supabase.from("subjects").select("id, name, code, programme_id, semester_id").eq("institution_id", institutionId).eq("status", "ACTIVE").order("name").limit(400),
      supabase.from("specializations").select("id, name, programme_id").eq("institution_id", institutionId).eq("status", "ACTIVE").order("name").limit(200),
      listFacultyMappingOptions(),
    ]);

  if (
    programmes.error ||
    batches.error ||
    semesters.error ||
    sections.error ||
    subjects.error ||
    specializations.error
  ) {
    throw new AppError("INTERNAL_ERROR");
  }

  return {
    programmes: (programmes.data ?? []).map((row) => ({ id: row.id, label: `${row.code} — ${row.name}` })),
    batches: (batches.data ?? []).map((row) => ({ id: row.id, label: row.name, programmeId: row.programme_id })),
    semesters: (semesters.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      programmeId: row.programme_id,
    })),
    sections: (sections.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      batchId: row.batch_id,
      semesterId: row.semester_id,
    })),
    subjects: (subjects.data ?? []).map((row) => ({
      id: row.id,
      label: `${row.code} — ${row.name}`,
      programmeId: row.programme_id,
      semesterId: row.semester_id,
    })),
    specializations: (specializations.data ?? []).map((row) => ({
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
    batches: [] as Array<MasterOption & { programmeId: string }>,
    semesters: [] as Array<MasterOption & { programmeId: string }>,
    sections: [] as Array<MasterOption & { batchId: string; semesterId: string }>,
    subjects: [] as Array<MasterOption & { programmeId: string; semesterId: string | null }>,
    specializations: [] as Array<MasterOption & { programmeId: string }>,
    faculty: [] as MasterOption[],
  };
}

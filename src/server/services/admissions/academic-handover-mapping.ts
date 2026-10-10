import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionOfferingAcademicMappingSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import {
  requireAdmissionsSetupManager,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import type { AdmissionOfferingAcademicMapping } from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: import("zod").ZodError };
  },
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

function mapWriteError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Mapping was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  if (error?.code === "23505") {
    throw new AppError(
      "CONFLICT",
      "An active mapping already exists for this offering and awarding university.",
    );
  }
  logger.error("Admissions academic mapping mutation failed", {
    code: error?.code ?? "UNKNOWN",
  });
  throw new AppError("INTERNAL_ERROR");
}

export type AcademicOption = { id: string; label: string };

export async function listBatchesForProgramme(
  programmeId: string,
): Promise<AcademicOption[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("batches")
    .select("id, name, code")
    .eq("institution_id", institutionId)
    .eq("programme_id", programmeId)
    .eq("status", "ACTIVE")
    .order("name");
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => ({
    id: row.id as string,
    label: row.code ? `${row.code} — ${row.name}` : (row.name as string),
  }));
}

export async function listSemestersForProgramme(
  programmeId: string,
): Promise<AcademicOption[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("semesters")
    .select("id, name, sequence_no")
    .eq("institution_id", institutionId)
    .eq("programme_id", programmeId)
    .eq("status", "ACTIVE")
    .order("sequence_no");
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => ({
    id: row.id as string,
    label: row.name as string,
  }));
}

export async function listSectionsForBatchSemester(
  batchId: string,
  semesterId: string,
): Promise<AcademicOption[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("sections")
    .select("id, name")
    .eq("institution_id", institutionId)
    .eq("batch_id", batchId)
    .eq("semester_id", semesterId)
    .eq("status", "ACTIVE")
    .order("name");
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => ({
    id: row.id as string,
    label: row.name as string,
  }));
}

export async function listOfferingAcademicMappings(): Promise<
  AdmissionOfferingAcademicMapping[]
> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_offering_academic_mappings")
    .select("*")
    .eq("institution_id", institutionId)
    .order("updated_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionOfferingAcademicMapping[];
}

export async function getOfferingAcademicMapping(
  offeringId: string,
  awardingUniversityId?: string | null,
): Promise<AdmissionOfferingAcademicMapping | null> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_offering_academic_mappings")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("admission_program_offering_id", offeringId)
    .eq("status", "ACTIVE");
  if (awardingUniversityId) {
    query = query.eq("awarding_university_id", awardingUniversityId);
  } else {
    query = query.is("awarding_university_id", null);
  }
  const { data, error } = await query.maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data as AdmissionOfferingAcademicMapping | null) ?? null;
}

export async function upsertOfferingAcademicMapping(
  input: unknown,
  clientInstitutionId: string,
): Promise<AdmissionOfferingAcademicMapping> {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionOfferingAcademicMappingSchema, {
    admissionProgramOfferingId: raw.admissionProgramOfferingId,
    awardingUniversityId: raw.awardingUniversityId,
    programmeId: raw.programmeId,
    batchId: raw.batchId,
    semesterId: raw.semesterId,
    sectionId: raw.sectionId,
    status: raw.status ?? "ACTIVE",
  });
  const institutionId = ctx.session.user.institution_id;
  const actorId = ctx.session.user.id;
  const supabase = await createAuthenticatedServerClient();

  const { data: offering, error: offeringError } = await supabase
    .from("admission_program_offerings")
    .select("id, programme_id")
    .eq("id", data.admissionProgramOfferingId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (offeringError) throw new AppError("INTERNAL_ERROR");
  if (!offering) throw new AppError("NOT_FOUND", "Programme offering was not found.");
  if (offering.programme_id !== data.programmeId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Mapping programme must match the offering programme.",
    );
  }

  const { data: existing } = await supabase
    .from("admission_offering_academic_mappings")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("admission_program_offering_id", data.admissionProgramOfferingId)
    .eq("awarding_university_id", data.awardingUniversityId)
    .eq("status", "ACTIVE")
    .maybeSingle();

  if (existing?.id) {
    const { data: updated, error } = await supabase
      .from("admission_offering_academic_mappings")
      .update({
        awarding_university_id: data.awardingUniversityId,
        programme_id: data.programmeId,
        batch_id: data.batchId,
        semester_id: data.semesterId,
        section_id: data.sectionId,
        status: data.status,
        updated_by: actorId,
      })
      .eq("id", existing.id)
      .eq("institution_id", institutionId)
      .select("*")
      .single();
    if (error) mapWriteError(error);
    return updated as AdmissionOfferingAcademicMapping;
  }

  const { data: inserted, error } = await supabase
    .from("admission_offering_academic_mappings")
    .insert({
      institution_id: institutionId,
      admission_program_offering_id: data.admissionProgramOfferingId,
      awarding_university_id: data.awardingUniversityId,
      programme_id: data.programmeId,
      batch_id: data.batchId,
      semester_id: data.semesterId,
      section_id: data.sectionId,
      status: data.status,
      created_by: actorId,
      updated_by: actorId,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error);
  return inserted as AdmissionOfferingAcademicMapping;
}

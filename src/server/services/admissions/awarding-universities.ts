import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionApplicationAwardingUniversitySchema,
  admissionAwardingUniversityUpsertSchema,
  admissionOfferingUniversityUpsertSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import {
  requireAdmissionsSetupManager,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import type {
  AdmissionAwardingUniversity,
  AdmissionProgramOfferingUniversity,
} from "@/types/admissions";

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

function mapRpcError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Record was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "A matching awarding university record already exists.");
  }
  logger.error("Awarding university mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

export async function listAwardingUniversities(options?: {
  status?: "ACTIVE" | "INACTIVE" | "ALL";
}): Promise<AdmissionAwardingUniversity[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_awarding_universities")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .order("name");
  if (options?.status && options.status !== "ALL") {
    query = query.eq("status", options.status);
  }
  const { data, error } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionAwardingUniversity[];
}

export async function upsertAwardingUniversity(
  input: unknown,
  clientInstitutionId: string,
): Promise<AdmissionAwardingUniversity> {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionAwardingUniversityUpsertSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const payload = {
    institution_id: institutionId,
    code: data.code.trim().toUpperCase(),
    name: data.name.trim(),
    country: data.country?.trim() || null,
    status: data.status ?? "ACTIVE",
    updated_by: ctx.session.user.id,
  };
  if (data.id) {
    const { data: row, error } = await supabase
      .from("admission_awarding_universities")
      .update(payload)
      .eq("id", data.id)
      .eq("institution_id", institutionId)
      .select("*")
      .maybeSingle();
    if (error) mapRpcError(error);
    if (!row) throw new AppError("NOT_FOUND", "Awarding university was not found.");
    return row as AdmissionAwardingUniversity;
  }
  const { data: row, error } = await supabase
    .from("admission_awarding_universities")
    .insert({ ...payload, created_by: ctx.session.user.id })
    .select("*")
    .maybeSingle();
  if (error) mapRpcError(error);
  return row as AdmissionAwardingUniversity;
}

export async function listActiveOfferingUniversityOptions(): Promise<
  Array<{
    offeringId: string;
    awardingUniversityId: string;
    name: string;
    code: string;
  }>
> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  // Disambiguate: offering_universities has two FKs to awarding_universities
  // (id-only + composite id/institution_id). Unhinted embeds fail in PostgREST.
  const { data, error } = await supabase
    .from("admission_program_offering_universities")
    .select(
      "admission_program_offering_id, awarding_university_id, admission_awarding_universities!admission_program_offering_universities_university_inst_fkey!inner(code, name, status)",
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "ACTIVE");
  if (error) {
    logger.error("Failed to list active offering university options", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? [])
    .map((row) => {
      const univ = row.admission_awarding_universities as
        | { code?: string; name?: string; status?: string }
        | { code?: string; name?: string; status?: string }[]
        | null;
      const u = Array.isArray(univ) ? univ[0] : univ;
      if (u?.status !== "ACTIVE") return null;
      return {
        offeringId: row.admission_program_offering_id as string,
        awardingUniversityId: row.awarding_university_id as string,
        name: u?.name ?? "University",
        code: u?.code ?? "",
      };
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
}

export async function listOfferingUniversities(
  offeringId: string,
  options?: { status?: "ACTIVE" | "INACTIVE" | "ALL" },
): Promise<AdmissionProgramOfferingUniversity[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_program_offering_universities")
    .select(
      "*, admission_awarding_universities!admission_program_offering_universities_university_inst_fkey!inner(code, name)",
    )
    .eq("institution_id", institutionId)
    .eq("admission_program_offering_id", offeringId)
    .order("created_at");
  if (options?.status && options.status !== "ALL") {
    query = query.eq("status", options.status);
  }
  const { data, error } = await query;
  if (error) {
    logger.error("Failed to list offering universities", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => {
    const univ = row.admission_awarding_universities as
      | { code?: string; name?: string }
      | { code?: string; name?: string }[]
      | null;
    const u = Array.isArray(univ) ? univ[0] : univ;
    return {
      id: row.id as string,
      institution_id: row.institution_id as string,
      admission_program_offering_id: row.admission_program_offering_id as string,
      awarding_university_id: row.awarding_university_id as string,
      status: row.status as "ACTIVE" | "INACTIVE",
      seat_capacity: (row.seat_capacity as number | null) ?? null,
      created_at: row.created_at as string,
      updated_at: row.updated_at as string,
      created_by: (row.created_by as string | null) ?? null,
      updated_by: (row.updated_by as string | null) ?? null,
      university_code: u?.code,
      university_name: u?.name,
    };
  });
}

export async function upsertOfferingUniversity(
  input: unknown,
  clientInstitutionId: string,
): Promise<AdmissionProgramOfferingUniversity> {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionOfferingUniversityUpsertSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: existing } = await supabase
    .from("admission_program_offering_universities")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("admission_program_offering_id", data.admissionProgramOfferingId)
    .eq("awarding_university_id", data.awardingUniversityId)
    .maybeSingle();

  const payload = {
    institution_id: institutionId,
    admission_program_offering_id: data.admissionProgramOfferingId,
    awarding_university_id: data.awardingUniversityId,
    seat_capacity: data.seatCapacity ?? null,
    status: data.status ?? "ACTIVE",
    updated_by: ctx.session.user.id,
  };

  if (existing?.id) {
    const { data: row, error } = await supabase
      .from("admission_program_offering_universities")
      .update(payload)
      .eq("id", existing.id)
      .eq("institution_id", institutionId)
      .select("*")
      .maybeSingle();
    if (error) mapRpcError(error);
    return row as AdmissionProgramOfferingUniversity;
  }

  const { data: row, error } = await supabase
    .from("admission_program_offering_universities")
    .insert({ ...payload, created_by: ctx.session.user.id })
    .select("*")
    .maybeSingle();
  if (error) mapRpcError(error);
  return row as AdmissionProgramOfferingUniversity;
}

export async function setApplicationAwardingUniversity(
  input: unknown,
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsSetupManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionApplicationAwardingUniversitySchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc(
    "set_admission_application_awarding_university",
    {
      p_application_id: data.applicationId,
      p_awarding_university_id: data.awardingUniversityId,
      p_reason: data.reason ?? null,
    },
  );
  if (error) mapRpcError(error);
  return row;
}

import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { admissionLeadDetailsUpdateSchema, zodFieldErrors } from "@/lib/validation/admissions";
import { requireAdmissionsLeadsWriter } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { getLead, updateLead } from "@/server/services/admissions/leads";
import type { AdmissionLeadListItem } from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: import("zod").ZodError };
  },
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

export type LeadEditCatalogues = {
  programmes: Array<{ id: string; code: string; name: string }>;
  offerings: Array<{ id: string; programmeId: string; label: string }>;
};

export async function loadLeadEditCatalogues(leadId: string): Promise<LeadEditCatalogues> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  const lead = await getLead(leadId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const [{ data: programmes, error: programmeError }, { data: offerings, error: offeringError }] =
    await Promise.all([
      supabase
        .from("programmes")
        .select("id, code, name")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .order("name")
        .limit(200),
      supabase
        .from("admission_program_offerings")
        .select(
          "id, programme_id, programmes!admission_program_offerings_programme_id_fkey ( code, name ), admission_intakes!admission_program_offerings_admission_intake_id_fkey ( name )",
        )
        .eq("institution_id", institutionId)
        .eq("status", "OPEN")
        .order("updated_at", { ascending: false })
        .limit(200),
    ]);
  if (programmeError || offeringError) throw new AppError("INTERNAL_ERROR");

  const programmeRows = (programmes ?? []) as Array<{ id: string; code: string; name: string }>;
  if (lead.programme_id && !programmeRows.some((row) => row.id === lead.programme_id)) {
    const { data: currentProgramme } = await supabase
      .from("programmes")
      .select("id, code, name")
      .eq("institution_id", institutionId)
      .eq("id", lead.programme_id)
      .maybeSingle();
    if (currentProgramme) {
      programmeRows.unshift(currentProgramme as { id: string; code: string; name: string });
    }
  }

  const offeringRows = ((offerings ?? []) as Array<Record<string, unknown>>).map((row) => {
    const programme = Array.isArray(row.programmes) ? row.programmes[0] : row.programmes;
    const intake = Array.isArray(row.admission_intakes) ? row.admission_intakes[0] : row.admission_intakes;
    const code = (programme as { code?: string } | null)?.code ?? "";
    const name = (programme as { name?: string } | null)?.name ?? "Programme";
    const intakeName = (intake as { name?: string } | null)?.name ?? "Intake";
    return {
      id: String(row.id),
      programmeId: String(row.programme_id ?? ""),
      label: `${code} · ${name} · ${intakeName}`,
    };
  });

  if (
    lead.admission_program_offering_id &&
    !offeringRows.some((row) => row.id === lead.admission_program_offering_id)
  ) {
    offeringRows.unshift({
      id: lead.admission_program_offering_id,
      programmeId: lead.programme_id ?? "",
      label: lead.offering_label ?? "Current offering",
    });
  }

  return { programmes: programmeRows, offerings: offeringRows };
}

export async function updateLeadDetails(
  input: unknown,
  clientInstitutionId: string,
): Promise<AdmissionLeadListItem> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadDetailsUpdateSchema, input);
  const current = await getLead(data.id);
  if (current.status === "CONVERTED") {
    throw new AppError("VALIDATION_ERROR", "Converted leads cannot be edited.");
  }

  if (data.admissionProgramOfferingId) {
    const supabase = await createAuthenticatedServerClient();
    const { data: offering, error } = await supabase
      .from("admission_program_offerings")
      .select("id, programme_id")
      .eq("institution_id", ctx.session.user.institution_id)
      .eq("id", data.admissionProgramOfferingId)
      .maybeSingle();
    if (error) throw new AppError("INTERNAL_ERROR");
    if (!offering) {
      throw new AppError("VALIDATION_ERROR", "Select a valid programme offering.", {
        fieldErrors: { admissionProgramOfferingId: "Select a valid programme offering." },
      });
    }
    if (data.programmeId && offering.programme_id && offering.programme_id !== data.programmeId) {
      throw new AppError("VALIDATION_ERROR", "The offering does not belong to the selected programme.", {
        fieldErrors: { admissionProgramOfferingId: "Select an offering for the chosen programme." },
      });
    }
  }

  await updateLead(
    {
      id: data.id,
      firstName: data.firstName,
      middleName: current.middle_name,
      lastName: data.lastName,
      email: data.email,
      mobile: data.mobile,
      alternateMobile: data.alternateMobile,
      programmeId: data.programmeId,
      admissionProgramOfferingId: data.admissionProgramOfferingId,
      collegeName: data.collegeName,
      collegeDegree: data.collegeDegree,
      source: current.source,
      enquirySummary: current.enquiry_summary,
      nextFollowUpAt: current.next_follow_up_at,
    },
    clientInstitutionId,
  );

  return getLead(data.id);
}

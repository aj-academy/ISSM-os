import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionFeeDiscussionSaveSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import {
  requireAdmissionsApplicationsWriter,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AdmissionApplicationFeePanel,
  AdmissionFeeDiscussion,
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

function mapDiscussion(row: Record<string, unknown>): AdmissionFeeDiscussion {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    application_id: String(row.application_id),
    status: row.status as AdmissionFeeDiscussion["status"],
    proposed_amount:
      row.proposed_amount == null || row.proposed_amount === ""
        ? null
        : Number(row.proposed_amount),
    agreed_amount:
      row.agreed_amount == null || row.agreed_amount === "" ? null : Number(row.agreed_amount),
    currency_code: String(row.currency_code ?? "INR"),
    scholarship_notes: (row.scholarship_notes as string | null) ?? null,
    payment_plan_notes: (row.payment_plan_notes as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null,
    discussed_by: (row.discussed_by as string | null) ?? null,
    discussed_at: (row.discussed_at as string | null) ?? null,
    revision: Number(row.revision ?? 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function getApplicationFeePanel(
  applicationId: string,
): Promise<AdmissionApplicationFeePanel> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_fee_discussions")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("application_id", applicationId)
    .maybeSingle();
  if (error) {
    logger.error("Fee discussion load failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return { discussion: data ? mapDiscussion(data as Record<string, unknown>) : null };
}

export async function saveFeeDiscussion(
  input: unknown,
  institutionId: string,
): Promise<{ id: string }> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  if (ctx.session.user.institution_id !== institutionId) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  const payload = parseOrThrow(admissionFeeDiscussionSaveSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const userId = ctx.session.user.id;

  const { data: selection, error: selectionError } = await supabase
    .from("admission_selection_decisions")
    .select("decision")
    .eq("institution_id", institutionId)
    .eq("application_id", payload.applicationId)
    .maybeSingle();
  if (selectionError) throw new AppError("INTERNAL_ERROR");
  if (selection?.decision !== "SELECTED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Fee discussion requires a SELECTED selection decision.",
    );
  }

  const { data: existing, error: existingError } = await supabase
    .from("admission_fee_discussions")
    .select("id, revision, status")
    .eq("institution_id", institutionId)
    .eq("application_id", payload.applicationId)
    .maybeSingle();
  if (existingError) throw new AppError("INTERNAL_ERROR");

  if (existing?.status === "COMPLETED" && !payload.complete) {
    throw new AppError("VALIDATION_ERROR", "Fee discussion is already completed.");
  }

  const base = {
    proposed_amount: payload.proposedAmount ?? null,
    agreed_amount: payload.agreedAmount ?? null,
    currency_code: (payload.currencyCode ?? "INR").toUpperCase(),
    scholarship_notes: payload.scholarshipNotes?.trim() || null,
    payment_plan_notes: payload.paymentPlanNotes?.trim() || null,
    remarks: payload.remarks?.trim() || null,
    updated_by: userId,
  };

  if (existing) {
    const patch = {
      ...base,
      revision: Number(existing.revision ?? 1) + 1,
      ...(payload.complete
        ? {
            status: "COMPLETED",
            discussed_by: userId,
            discussed_at: new Date().toISOString(),
          }
        : {}),
    };
    const { data, error } = await supabase
      .from("admission_fee_discussions")
      .update(patch)
      .eq("id", existing.id)
      .eq("institution_id", institutionId)
      .select("id")
      .single();
    if (error) {
      logger.error("Fee discussion update failed", { code: error.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR");
    }
    return { id: data.id as string };
  }

  const insert = {
    institution_id: institutionId,
    application_id: payload.applicationId,
    ...base,
    created_by: userId,
    ...(payload.complete
      ? {
          status: "COMPLETED",
          discussed_by: userId,
          discussed_at: new Date().toISOString(),
        }
      : { status: "DRAFT" }),
  };
  const { data, error } = await supabase
    .from("admission_fee_discussions")
    .insert(insert)
    .select("id")
    .single();
  if (error) {
    logger.error("Fee discussion insert failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return { id: data.id as string };
}

import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionCounsellorDiscussionSaveSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import {
  requireAdmissionsApplicationsWriter,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AdmissionApplicationCounsellorPanel,
  AdmissionCounsellorDiscussion,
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

function mapDiscussion(row: Record<string, unknown>): AdmissionCounsellorDiscussion {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    application_id: String(row.application_id),
    status: row.status as AdmissionCounsellorDiscussion["status"],
    interest_level: (row.interest_level as string | null) ?? null,
    concerns: (row.concerns as string | null) ?? null,
    recommendation: (row.recommendation as string | null) ?? null,
    next_action_notes: (row.next_action_notes as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null,
    discussed_by: (row.discussed_by as string | null) ?? null,
    discussed_at: (row.discussed_at as string | null) ?? null,
    revision: Number(row.revision ?? 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function getApplicationCounsellorPanel(
  applicationId: string,
): Promise<AdmissionApplicationCounsellorPanel> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_counsellor_discussions")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("application_id", applicationId)
    .maybeSingle();
  if (error) {
    logger.error("Counsellor discussion load failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return { discussion: data ? mapDiscussion(data as Record<string, unknown>) : null };
}

export async function saveCounsellorDiscussion(
  input: unknown,
  institutionId: string,
): Promise<{ id: string }> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  if (ctx.session.user.institution_id !== institutionId) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  const payload = parseOrThrow(admissionCounsellorDiscussionSaveSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const userId = ctx.session.user.id;

  const { data: existing, error: existingError } = await supabase
    .from("admission_counsellor_discussions")
    .select("id, revision, status")
    .eq("institution_id", institutionId)
    .eq("application_id", payload.applicationId)
    .maybeSingle();
  if (existingError) throw new AppError("INTERNAL_ERROR");

  if (existing?.status === "COMPLETED" && !payload.complete) {
    throw new AppError("VALIDATION_ERROR", "Counsellor discussion is already completed.");
  }

  const base = {
    interest_level: payload.interestLevel?.trim() || null,
    concerns: payload.concerns?.trim() || null,
    recommendation: payload.recommendation?.trim() || null,
    next_action_notes: payload.nextActionNotes?.trim() || null,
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
      .from("admission_counsellor_discussions")
      .update(patch)
      .eq("id", existing.id)
      .eq("institution_id", institutionId)
      .select("id")
      .single();
    if (error) {
      logger.error("Counsellor discussion update failed", { code: error.code ?? "UNKNOWN" });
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
    .from("admission_counsellor_discussions")
    .insert(insert)
    .select("id")
    .single();
  if (error) {
    logger.error("Counsellor discussion insert failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return { id: data.id as string };
}

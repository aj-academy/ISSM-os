import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_DEFAULT_TEMPLATES,
  unknownVariablesInDefaultTemplate,
  type AdmissionDefaultTemplateCode,
} from "@/lib/admissions/communications/default-templates";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import type { RoleCode } from "@/types/roles";

export type EnsureDefaultTemplatesResult = {
  created: string[];
  existing: string[];
};

/**
 * Installs the default admissions email templates for an institution.
 * Idempotent: templates are keyed by `code`, existing rows are never
 * overwritten (staff edits and deactivation are preserved).
 */
export async function ensureDefaultAdmissionsTemplates(
  institutionId: string,
): Promise<EnsureDefaultTemplatesResult> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
  const ctx = await requireAdmissionsLeadOpsManager();
  const scopedInstitutionId = resolveInstitutionId(ctx.session.user.institution_id, institutionId);
  const supabase = await createAuthenticatedServerClient();

  const { data: existingRows, error: existingError } = await supabase
    .from("admission_communication_templates")
    .select("code")
    .eq("institution_id", scopedInstitutionId)
    .not("code", "is", null);
  if (existingError) {
    logger.error("ensureDefaultAdmissionsTemplates lookup failed", { code: existingError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const have = new Set((existingRows ?? []).map((row) => String(row.code)));

  const created: string[] = [];
  const existing: string[] = [];
  for (const template of ADMISSION_DEFAULT_TEMPLATES) {
    if (have.has(template.code)) {
      existing.push(template.code);
      continue;
    }
    if (unknownVariablesInDefaultTemplate(template).length > 0) {
      // Defensive: never install a template that would be rejected on save.
      logger.error("Default admissions template uses non-allowlisted variables", {
        code: template.code,
      });
      continue;
    }
    const { error } = await supabase.from("admission_communication_templates").insert({
      institution_id: scopedInstitutionId,
      code: template.code,
      name: template.name,
      channel: "EMAIL",
      active: true,
      subject: template.subject,
      body_text: template.bodyText,
      body_html: null,
      variable_map: {},
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    });
    if (error) {
      if (error.code === "23505") {
        existing.push(template.code);
        continue;
      }
      logger.error("ensureDefaultAdmissionsTemplates insert failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    created.push(template.code);
  }

  if (created.length > 0) {
    await writeAuditLog({
      institutionId: scopedInstitutionId,
      actorUserId: ctx.session.user.id,
      actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
      action: "COMMUNICATION_DEFAULT_TEMPLATES_INSTALLED",
      entityType: "ADMISSION_COMMUNICATION_TEMPLATE",
      entityId: scopedInstitutionId,
      after: { created },
    });
  }

  return { created, existing };
}

async function selectActiveEmailTemplateIdByCode(institutionId: string, code: string) {
  const service = createServiceRoleClient();
  const { data } = await service
    .from("admission_communication_templates")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("code", code)
    .eq("channel", "EMAIL")
    .eq("active", true)
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/**
 * Resolves the active EMAIL template with an exact default `code`.
 * When missing, installs defaults (best-effort: callers without Lead Ops
 * permission simply get `null`) and looks again. Deactivated defaults stay
 * unresolved so staff intent is respected.
 */
export async function resolveDefaultTemplateId(
  institutionId: string,
  code: AdmissionDefaultTemplateCode,
  options: { ensure?: boolean } = {},
): Promise<string | null> {
  const found = await selectActiveEmailTemplateIdByCode(institutionId, code);
  if (found || options.ensure === false) return found;
  try {
    await ensureDefaultAdmissionsTemplates(institutionId);
  } catch {
    return null;
  }
  return selectActiveEmailTemplateIdByCode(institutionId, code);
}

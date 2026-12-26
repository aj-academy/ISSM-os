import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_DEFAULT_WHATSAPP_TEMPLATES,
  unknownVariablesInWhatsAppDefaultTemplate,
} from "@/lib/admissions/communications/default-whatsapp-templates";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import type { RoleCode } from "@/types/roles";

export type EnsureDefaultWhatsAppTemplatesResult = {
  created: string[];
  existing: string[];
  skippedInvalid: string[];
};

/**
 * Installs the WhatsApp Template Manager V1 catalog.
 * Idempotent by `code`. Never overwrites existing rows and never restores deleted ones.
 */
export async function ensureDefaultWhatsAppTemplates(
  institutionId: string,
): Promise<EnsureDefaultWhatsAppTemplatesResult> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const ctx = await requireAdmissionsLeadOpsManager();
  const scopedInstitutionId = resolveInstitutionId(ctx.session.user.institution_id, institutionId);
  const supabase = await createAuthenticatedServerClient();

  const { data: existingRows, error: existingError } = await supabase
    .from("admission_communication_templates")
    .select("code")
    .eq("institution_id", scopedInstitutionId)
    .eq("channel", "WHATSAPP")
    .not("code", "is", null);
  if (existingError) {
    logger.error("ensureDefaultWhatsAppTemplates lookup failed", { code: existingError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const have = new Set((existingRows ?? []).map((row) => String(row.code)));

  const created: string[] = [];
  const existing: string[] = [];
  const skippedInvalid: string[] = [];

  for (const template of ADMISSION_DEFAULT_WHATSAPP_TEMPLATES) {
    if (have.has(template.code)) {
      existing.push(template.code);
      continue;
    }
    if (unknownVariablesInWhatsAppDefaultTemplate(template).length > 0) {
      logger.error("Default WhatsApp template uses non-allowlisted variables", {
        code: template.code,
      });
      skippedInvalid.push(template.code);
      continue;
    }

    const { error } = await supabase.from("admission_communication_templates").insert({
      institution_id: scopedInstitutionId,
      code: template.code,
      name: template.name,
      channel: "WHATSAPP",
      // Catalog installs as inactive Draft until Meta approval + staff activation.
      active: false,
      subject: null,
      body_text: template.bodyText,
      body_html: null,
      whatsapp_template_name: template.whatsappTemplateName,
      whatsapp_language: "en",
      primary_language: "en",
      product_category: template.productCategory,
      meta_category: template.metaCategory,
      meta_status: "DRAFT",
      usage_notes: template.usageNotes,
      audience_notes: template.audienceNotes,
      variable_map: template.variableMap,
      version: 1,
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    });
    if (error) {
      if (error.code === "23505") {
        existing.push(template.code);
        continue;
      }
      logger.error("ensureDefaultWhatsAppTemplates insert failed", {
        code: error.code,
        templateCode: template.code,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    created.push(template.code);
  }

  if (created.length > 0) {
    await writeAuditLog({
      institutionId: scopedInstitutionId,
      actorUserId: ctx.session.user.id,
      actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
      action: "WHATSAPP_DEFAULT_TEMPLATES_INSTALLED",
      entityType: "ADMISSION_COMMUNICATION_TEMPLATE",
      entityId: scopedInstitutionId,
      after: { created, existingCount: existing.length },
    });
  }

  return { created, existing, skippedInvalid };
}

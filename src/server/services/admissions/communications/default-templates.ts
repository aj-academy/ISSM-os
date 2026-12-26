import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE } from "@/lib/admissions/communications/email-diagnostics-policy";
import {
  ADMISSION_DEFAULT_TEMPLATES,
  defaultTemplateByCode,
  replacementForShippedInterviewInvitation,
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

export type EnsureDiagnosticTemplateResult =
  | { status: "existing"; templateId: string }
  | { status: "created"; templateId: string }
  | { status: "missing_definition" }
  | { status: "inactive"; templateId: string };

/**
 * Installs the default admissions email templates for an institution.
 * Idempotent: templates are keyed by `code`, existing rows are never
 * overwritten (staff edits and deactivation are preserved).
 */
export async function ensureDefaultAdmissionsTemplates(
  institutionId: string,
): Promise<EnsureDefaultTemplatesResult> {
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

  await upgradeShippedInterviewInvitation(scopedInstitutionId);

  return { created, existing };
}

/**
 * Diagnostics-only seed: inserts SMTP_LIVE_QA when missing.
 * Never installs other default templates and never upgrades interview copy.
 */
export async function ensureDiagnosticEmailTemplate(
  institutionId: string,
): Promise<EnsureDiagnosticTemplateResult> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const ctx = await requireAdmissionsLeadOpsManager();
  const scopedInstitutionId = resolveInstitutionId(ctx.session.user.institution_id, institutionId);
  const definition = defaultTemplateByCode(ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE);
  if (!definition || unknownVariablesInDefaultTemplate(definition).length > 0) {
    return { status: "missing_definition" };
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: existing, error: existingError } = await supabase
    .from("admission_communication_templates")
    .select("id, active")
    .eq("institution_id", scopedInstitutionId)
    .eq("code", ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE)
    .eq("channel", "EMAIL")
    .maybeSingle();
  if (existingError) {
    logger.error("ensureDiagnosticEmailTemplate lookup failed", { code: existingError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (existing?.id) {
    if (existing.active !== true) {
      return { status: "inactive", templateId: String(existing.id) };
    }
    return { status: "existing", templateId: String(existing.id) };
  }

  const { data: inserted, error } = await supabase
    .from("admission_communication_templates")
    .insert({
      institution_id: scopedInstitutionId,
      code: definition.code,
      name: definition.name,
      channel: "EMAIL",
      active: true,
      subject: definition.subject,
      body_text: definition.bodyText,
      body_html: null,
      variable_map: {},
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("id")
    .maybeSingle();
  if (error) {
    if (error.code === "23505") {
      const { data: raced } = await supabase
        .from("admission_communication_templates")
        .select("id, active")
        .eq("institution_id", scopedInstitutionId)
        .eq("code", ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE)
        .eq("channel", "EMAIL")
        .maybeSingle();
      if (raced?.id) {
        if (raced.active !== true) {
          return { status: "inactive", templateId: String(raced.id) };
        }
        return { status: "existing", templateId: String(raced.id) };
      }
    }
    logger.error("ensureDiagnosticEmailTemplate insert failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!inserted?.id) {
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId: scopedInstitutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "COMMUNICATION_DIAGNOSTIC_TEMPLATE_INSTALLED",
    entityType: "ADMISSION_COMMUNICATION_TEMPLATE",
    entityId: String(inserted.id),
    after: { code: ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE },
  });

  return { status: "created", templateId: String(inserted.id) };
}

/** Replaces only an untouched shipped invitation. Custom subject, body, or HTML is left as saved. */
export async function upgradeShippedInterviewInvitation(institutionId: string) {
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_communication_templates")
    .select("id, subject, body_text, body_html")
    .eq("institution_id", institutionId)
    .eq("code", "INTERVIEW_INVITATION_STUDENT")
    .eq("channel", "EMAIL")
    .maybeSingle();
  if (error || !data) return "unchanged" as const;
  const next = replacementForShippedInterviewInvitation({
    subject: (data.subject as string | null) ?? null,
    bodyText: (data.body_text as string | null) ?? null,
    bodyHtml: (data.body_html as string | null) ?? null,
  });
  if (!next) return "unchanged" as const;
  const { error: updateError } = await service
    .from("admission_communication_templates")
    .update({ subject: next.subject, body_text: next.bodyText, body_html: null })
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .eq("code", "INTERVIEW_INVITATION_STUDENT");
  if (updateError) {
    logger.error("Shipped interview invitation upgrade failed", { code: updateError.code });
    return "unchanged" as const;
  }
  return "updated" as const;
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
  if (code === "INTERVIEW_INVITATION_STUDENT") {
    try {
      await upgradeShippedInterviewInvitation(institutionId);
    } catch {
      // A custom or unavailable template must not block scheduling.
    }
  }
  const found = await selectActiveEmailTemplateIdByCode(institutionId, code);
  if (found || options.ensure === false) return found;
  try {
    await ensureDefaultAdmissionsTemplates(institutionId);
  } catch {
    return null;
  }
  return selectActiveEmailTemplateIdByCode(institutionId, code);
}

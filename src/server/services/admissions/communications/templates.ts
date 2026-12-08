import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_COMMUNICATION_CHANNELS,
  ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST,
  findUnknownTemplateVariables,
} from "@/lib/admissions/communications/policy";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AdmissionCommunicationChannel,
  AdmissionCommunicationTemplate,
} from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function assertKnownVariables(input: {
  subject?: string | null;
  bodyHtml?: string | null;
  bodyText?: string | null;
  variableMap?: Record<string, string>;
}) {
  const unknown = findUnknownTemplateVariables([
    input.subject,
    input.bodyHtml,
    input.bodyText,
    ...Object.values(input.variableMap ?? {}).map((key) => `{{${key}}}`),
  ]);
  if (unknown.length > 0) {
    const message = `Unknown template variables: ${unknown.join(", ")}. Allowed: ${ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST.join(", ")}.`;
    throw new AppError("VALIDATION_ERROR", message, { fieldErrors: { bodyText: message } });
  }
}

function asTemplate(row: unknown): AdmissionCommunicationTemplate {
  const r = row as AdmissionCommunicationTemplate;
  return {
    ...r,
    variable_map:
      r.variable_map && typeof r.variable_map === "object" && !Array.isArray(r.variable_map)
        ? (r.variable_map as Record<string, string>)
        : {},
  };
}

export async function listCommunicationTemplates(options?: {
  channel?: AdmissionCommunicationChannel;
  activeOnly?: boolean;
}): Promise<AdmissionCommunicationTemplate[]> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_communication_templates")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .order("name", { ascending: true });
  if (options?.channel) query = query.eq("channel", options.channel);
  if (options?.activeOnly) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) {
    logger.error("listCommunicationTemplates failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map(asTemplate);
}

export async function getCommunicationTemplate(
  templateId: string,
): Promise<AdmissionCommunicationTemplate> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_communication_templates")
    .select("*")
    .eq("id", templateId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Template was not found.");
  return asTemplate(data);
}

export async function createCommunicationTemplate(input: {
  name: string;
  channel: AdmissionCommunicationChannel;
  subject?: string | null;
  bodyHtml?: string | null;
  bodyText?: string | null;
  whatsappTemplateName?: string | null;
  whatsappLanguage?: string | null;
  variableMap?: Record<string, string>;
  active?: boolean;
}): Promise<AdmissionCommunicationTemplate> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  if (!ADMISSION_COMMUNICATION_CHANNELS.includes(input.channel)) {
    throw new AppError("VALIDATION_ERROR", "Invalid channel.");
  }
  const name = input.name.trim();
  if (!name) throw new AppError("VALIDATION_ERROR", "Template name is required.");
  assertKnownVariables(input);

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_communication_templates")
    .insert({
      institution_id: ctx.session.user.institution_id,
      name,
      channel: input.channel,
      active: input.active !== false,
      subject: input.subject?.trim() || null,
      body_html: input.bodyHtml ?? null,
      body_text: input.bodyText ?? null,
      whatsapp_template_name: input.whatsappTemplateName?.trim() || null,
      whatsapp_language: input.whatsappLanguage?.trim() || "en",
      variable_map: input.variableMap ?? {},
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    logger.error("createCommunicationTemplate failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return asTemplate(data);
}

export async function updateCommunicationTemplate(input: {
  templateId: string;
  name?: string;
  subject?: string | null;
  bodyHtml?: string | null;
  bodyText?: string | null;
  whatsappTemplateName?: string | null;
  whatsappLanguage?: string | null;
  variableMap?: Record<string, string>;
  active?: boolean;
}): Promise<AdmissionCommunicationTemplate> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  assertKnownVariables(input);
  const patch: Record<string, unknown> = {
    updated_by: ctx.session.user.id,
    updated_at: new Date().toISOString(),
  };
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new AppError("VALIDATION_ERROR", "Template name is required.");
    patch.name = name;
  }
  if (input.subject !== undefined) patch.subject = input.subject?.trim() || null;
  if (input.bodyHtml !== undefined) patch.body_html = input.bodyHtml;
  if (input.bodyText !== undefined) patch.body_text = input.bodyText;
  if (input.whatsappTemplateName !== undefined) {
    patch.whatsapp_template_name = input.whatsappTemplateName?.trim() || null;
  }
  if (input.whatsappLanguage !== undefined) {
    patch.whatsapp_language = input.whatsappLanguage?.trim() || "en";
  }
  if (input.variableMap !== undefined) patch.variable_map = input.variableMap;
  if (input.active !== undefined) patch.active = input.active;

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_communication_templates")
    .update(patch)
    .eq("id", input.templateId)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .maybeSingle();
  if (error) {
    logger.error("updateCommunicationTemplate failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) throw new AppError("NOT_FOUND", "Template was not found.");
  return asTemplate(data);
}

/** Soft-delete / restore via `active` — keeps rule FKs intact. */
export async function setCommunicationTemplateActive(input: {
  templateId: string;
  active: boolean;
}): Promise<AdmissionCommunicationTemplate> {
  return updateCommunicationTemplate({
    templateId: input.templateId,
    active: input.active,
  });
}

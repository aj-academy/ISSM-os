import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_COMMUNICATION_CHANNELS,
  ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST,
  findUnknownTemplateVariables,
} from "@/lib/admissions/communications/policy";
import {
  isAdmissionTemplateMetaCategory,
  isAdmissionTemplateMetaStatus,
  isAdmissionTemplateProductCategory,
} from "@/lib/admissions/communications/template-manager-policy";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AdmissionCommunicationChannel,
  AdmissionCommunicationTemplate,
} from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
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

function parseOptionalEnum<T extends string>(
  value: string | null | undefined,
  guard: (v: unknown) => v is T,
  field: string,
): T | null {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return null;
  if (!guard(trimmed)) {
    throw new AppError("VALIDATION_ERROR", `Invalid ${field}.`);
  }
  return trimmed;
}

export async function listCommunicationTemplates(options?: {
  channel?: AdmissionCommunicationChannel;
  activeOnly?: boolean;
  productCategory?: string;
  metaStatus?: string;
  metaCategory?: string;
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
  if (options?.productCategory) query = query.eq("product_category", options.productCategory);
  if (options?.metaStatus) query = query.eq("meta_status", options.metaStatus);
  if (options?.metaCategory) query = query.eq("meta_category", options.metaCategory);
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
  productCategory?: string | null;
  metaCategory?: string | null;
  metaStatus?: string | null;
  usageNotes?: string | null;
  audienceNotes?: string | null;
  primaryLanguage?: string | null;
}): Promise<AdmissionCommunicationTemplate> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  if (!ADMISSION_COMMUNICATION_CHANNELS.includes(input.channel)) {
    throw new AppError("VALIDATION_ERROR", "Invalid channel.");
  }
  const name = input.name.trim();
  if (!name) throw new AppError("VALIDATION_ERROR", "Template name is required.");
  assertKnownVariables(input);

  const productCategory = parseOptionalEnum(
    input.productCategory,
    isAdmissionTemplateProductCategory,
    "product category",
  );
  const metaCategory = parseOptionalEnum(
    input.metaCategory,
    isAdmissionTemplateMetaCategory,
    "Meta category",
  );
  const metaStatus =
    parseOptionalEnum(input.metaStatus, isAdmissionTemplateMetaStatus, "Meta status") ?? "DRAFT";
  // Never allow staff to invent Meta approval without sync confirmation path.
  if (metaStatus === "APPROVED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Templates cannot be marked Meta-approved manually. Sync status from Meta after provider approval.",
    );
  }

  const primaryLanguage = (input.primaryLanguage?.trim() || input.whatsappLanguage?.trim() || "en").slice(
    0,
    15,
  );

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
      primary_language: primaryLanguage,
      product_category: productCategory,
      meta_category: input.channel === "WHATSAPP" ? metaCategory : null,
      meta_status: metaStatus,
      usage_notes: input.usageNotes?.trim().slice(0, 2000) || null,
      audience_notes: input.audienceNotes?.trim().slice(0, 2000) || null,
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
  productCategory?: string | null;
  metaCategory?: string | null;
  metaStatus?: string | null;
  usageNotes?: string | null;
  audienceNotes?: string | null;
  primaryLanguage?: string | null;
}): Promise<AdmissionCommunicationTemplate> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  assertKnownVariables(input);
  const existing = await getCommunicationTemplate(input.templateId);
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
  if (input.productCategory !== undefined) {
    patch.product_category = parseOptionalEnum(
      input.productCategory,
      isAdmissionTemplateProductCategory,
      "product category",
    );
  }
  if (input.metaCategory !== undefined) {
    patch.meta_category = parseOptionalEnum(
      input.metaCategory,
      isAdmissionTemplateMetaCategory,
      "Meta category",
    );
  }
  if (input.metaStatus !== undefined) {
    const metaStatus = parseOptionalEnum(
      input.metaStatus,
      isAdmissionTemplateMetaStatus,
      "Meta status",
    );
    if (metaStatus === "APPROVED" && existing.meta_status !== "APPROVED") {
      throw new AppError(
        "VALIDATION_ERROR",
        "Templates cannot be marked Meta-approved manually. Sync status from Meta after provider approval.",
      );
    }
    patch.meta_status = metaStatus ?? "DRAFT";
  }
  if (input.usageNotes !== undefined) {
    patch.usage_notes = input.usageNotes?.trim().slice(0, 2000) || null;
  }
  if (input.audienceNotes !== undefined) {
    patch.audience_notes = input.audienceNotes?.trim().slice(0, 2000) || null;
  }
  if (input.primaryLanguage !== undefined) {
    patch.primary_language = input.primaryLanguage?.trim().slice(0, 15) || "en";
  }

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

/** Duplicate an existing template as a new Draft custom row (no code; never restores deleted originals). */
export async function duplicateCommunicationTemplate(
  templateId: string,
): Promise<AdmissionCommunicationTemplate> {
  const source = await getCommunicationTemplate(templateId);
  return createCommunicationTemplate({
    name: `${source.name} (Copy)`,
    channel: source.channel,
    subject: source.subject,
    bodyHtml: source.body_html,
    bodyText: source.body_text,
    whatsappTemplateName: source.whatsapp_template_name
      ? `${source.whatsapp_template_name}_copy`
      : null,
    whatsappLanguage: source.whatsapp_language ?? "en",
    variableMap: source.variable_map,
    active: false,
    productCategory: source.product_category,
    metaCategory: source.meta_category,
    metaStatus: "DRAFT",
    usageNotes: source.usage_notes,
    audienceNotes: source.audience_notes,
    primaryLanguage: source.primary_language ?? source.whatsapp_language ?? "en",
  });
}

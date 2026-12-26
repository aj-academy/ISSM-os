import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_COMMUNICATION_CHANNELS,
  ADMISSION_COMMUNICATION_RECIPIENT_TYPES,
  ADMISSION_DOMAIN_EVENT_TYPES,
  normalizeAutomationRuleConditions,
  type AdmissionDomainEventType,
} from "@/lib/admissions/communications/policy";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AdmissionAutomationRule,
  AdmissionCommunicationChannel,
  AdmissionCommunicationRecipientType,
} from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function validatedConditions(input: Parameters<typeof normalizeAutomationRuleConditions>[0]) {
  const result = normalizeAutomationRuleConditions(input);
  if (!result.ok) {
    throw new AppError("VALIDATION_ERROR", result.message, {
      fieldErrors: { [result.field]: result.message },
    });
  }
  return result.conditions;
}

function asRule(row: unknown): AdmissionAutomationRule {
  const r = row as AdmissionAutomationRule;
  return {
    ...r,
    conditions:
      r.conditions && typeof r.conditions === "object" && !Array.isArray(r.conditions)
        ? (r.conditions as Record<string, unknown>)
        : {},
  };
}

export async function listAutomationRules(options?: {
  eventType?: string;
  enabledOnly?: boolean;
  channel?: AdmissionCommunicationChannel;
}): Promise<AdmissionAutomationRule[]> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_automation_rules")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .order("name", { ascending: true });
  if (options?.eventType) query = query.eq("event_type", options.eventType);
  if (options?.enabledOnly) query = query.eq("enabled", true);
  if (options?.channel) query = query.eq("channel", options.channel);
  const { data, error } = await query;
  if (error) {
    logger.error("listAutomationRules failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map(asRule);
}

export async function createAutomationRule(input: {
  name: string;
  eventType: AdmissionDomainEventType | string;
  channel: AdmissionCommunicationChannel;
  templateId: string;
  recipientType: AdmissionCommunicationRecipientType;
  conditions?: Record<string, unknown>;
  delaySeconds?: number;
  enabled?: boolean;
}): Promise<AdmissionAutomationRule> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const name = input.name.trim();
  if (!name) throw new AppError("VALIDATION_ERROR", "Rule name is required.");
  if (!(ADMISSION_DOMAIN_EVENT_TYPES as readonly string[]).includes(input.eventType)) {
    throw new AppError("VALIDATION_ERROR", "Invalid event type.");
  }
  if (!ADMISSION_COMMUNICATION_CHANNELS.includes(input.channel)) {
    throw new AppError("VALIDATION_ERROR", "Invalid channel.");
  }
  if (!ADMISSION_COMMUNICATION_RECIPIENT_TYPES.includes(input.recipientType)) {
    throw new AppError("VALIDATION_ERROR", "Invalid recipient type.");
  }
  const conditions = validatedConditions({
    eventType: input.eventType,
    channel: input.channel,
    recipientType: input.recipientType,
    conditions: input.conditions,
  });
  const delay = Math.max(0, Math.min(input.delaySeconds ?? 0, 604800));

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_automation_rules")
    .insert({
      institution_id: ctx.session.user.institution_id,
      name,
      event_type: input.eventType,
      channel: input.channel,
      template_id: input.templateId,
      recipient_type: input.recipientType,
      conditions,
      delay_seconds: delay,
      enabled: input.enabled === true,
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    logger.error("createAutomationRule failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return asRule(data);
}

export async function updateAutomationRule(input: {
  ruleId: string;
  name?: string;
  enabled?: boolean;
  templateId?: string;
  recipientType?: AdmissionCommunicationRecipientType;
  conditions?: Record<string, unknown>;
  delaySeconds?: number;
}): Promise<AdmissionAutomationRule> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const patch: Record<string, unknown> = {
    updated_by: ctx.session.user.id,
    updated_at: new Date().toISOString(),
  };
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new AppError("VALIDATION_ERROR", "Rule name is required.");
    patch.name = name;
  }
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  if (input.templateId !== undefined) patch.template_id = input.templateId;
  if (input.recipientType !== undefined) {
    if (!ADMISSION_COMMUNICATION_RECIPIENT_TYPES.includes(input.recipientType)) {
      throw new AppError("VALIDATION_ERROR", "Invalid recipient type.");
    }
    patch.recipient_type = input.recipientType;
  }
  if (input.delaySeconds !== undefined) {
    patch.delay_seconds = Math.max(0, Math.min(input.delaySeconds, 604800));
  }

  const supabase = await createAuthenticatedServerClient();
  if (input.conditions !== undefined || input.recipientType !== undefined) {
    const { data: existing } = await supabase
      .from("admission_automation_rules")
      .select("event_type, channel, recipient_type, conditions")
      .eq("id", input.ruleId)
      .eq("institution_id", ctx.session.user.institution_id)
      .maybeSingle();
    if (!existing) throw new AppError("NOT_FOUND", "Rule was not found.");
    patch.conditions = validatedConditions({
      eventType: existing.event_type,
      channel: existing.channel,
      recipientType: input.recipientType ?? existing.recipient_type,
      conditions: input.conditions ?? (existing.conditions as Record<string, unknown> | null),
    });
  }

  const { data, error } = await supabase
    .from("admission_automation_rules")
    .update(patch)
    .eq("id", input.ruleId)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .maybeSingle();
  if (error) {
    logger.error("updateAutomationRule failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) throw new AppError("NOT_FOUND", "Rule was not found.");
  return asRule(data);
}

export async function setAutomationRuleEnabled(
  ruleId: string,
  enabled: boolean,
): Promise<AdmissionAutomationRule> {
  return updateAutomationRule({ ruleId, enabled });
}

import "server-only";

import {
  WHATSAPP_JOURNEY_CANCEL_ON_REPLY_KEY,
  WHATSAPP_JOURNEY_CATALOG,
  WHATSAPP_JOURNEY_CATEGORY_KEY,
  WHATSAPP_JOURNEY_CONDITION_KEY,
  WHATSAPP_JOURNEY_MAX_FOLLOW_UPS_KEY,
  WHATSAPP_JOURNEY_OFFICE_END_KEY,
  WHATSAPP_JOURNEY_OFFICE_HOURS_ONLY_KEY,
  WHATSAPP_JOURNEY_OFFICE_START_KEY,
  delaySecondsUntilOfficeHours,
  getWhatsAppJourney,
  isLeadStatusEligibleForJourney,
  isWhatsAppJourneyKey,
  journeyRuleInstallKey,
  type WhatsAppJourneyDefinition,
  type WhatsAppJourneyListItem,
} from "@/lib/admissions/communications/whatsapp-journeys";
import {
  evaluateWhatsAppSendGate,
  isApprovedWhatsAppTemplateName,
  parseWhatsAppChannelSecurityConfig,
} from "@/lib/admissions/communications/whatsapp-security";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsLeadOpsManager,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  filterVisibleRows,
  loadActorScopeContext,
  selectWithOptionalScope,
} from "@/server/identity/service-scope";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import { loadWhatsAppConsentStatus } from "@/server/services/admissions/communications/whatsapp-consent";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export type WhatsAppJourneyConfigRow = WhatsAppJourneyListItem["config"];
export type WhatsAppJourneyView = WhatsAppJourneyListItem;

async function institutionTimezone(institutionId: string): Promise<string> {
  const service = createServiceRoleClient();
  const { data } = await service
    .from("institutions")
    .select("timezone")
    .eq("id", institutionId)
    .maybeSingle();
  return (data?.timezone as string | null) || "Asia/Kolkata";
}

async function ensureTemplate(
  institutionId: string,
  journey: WhatsAppJourneyDefinition,
): Promise<string> {
  const service = createServiceRoleClient();
  const { data: existing } = await service
    .from("admission_communication_templates")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("code", journey.templateCode)
    .maybeSingle();
  if (existing?.id) return existing.id as string;

  if (journey.channel === "EMAIL") {
    const { data, error } = await service
      .from("admission_communication_templates")
      .insert({
        institution_id: institutionId,
        code: journey.templateCode,
        name: journey.name,
        channel: "EMAIL",
        active: true,
        subject: `[ISSM] ${journey.name}`,
        body_text:
          "Internal Admissions alert for {{lead_name}} / {{applicant_name}}.\n\nJourney: " +
          journey.key +
          "\nInstitution: {{institution_name}}\n\nThis message is for staff only.",
        body_html: null,
        whatsapp_template_name: null,
        whatsapp_language: null,
        variable_map: {},
        version: 1,
      })
      .select("id")
      .single();
    if (error || !data) {
      logger.error("ensure journey email template failed", { code: error?.code });
      throw new AppError("INTERNAL_ERROR", "Journey email template could not be created.");
    }
    return data.id as string;
  }

  const { data, error } = await service
    .from("admission_communication_templates")
    .insert({
      institution_id: institutionId,
      code: journey.templateCode,
      name: `WhatsApp · ${journey.name}`,
      channel: "WHATSAPP",
      active: false,
      subject: null,
      body_text: null,
      body_html: null,
      whatsapp_template_name: journey.placeholderTemplateName || null,
      whatsapp_language: "en",
      variable_map: { "1": "lead_name" },
      version: 1,
    })
    .select("id")
    .single();
  if (error || !data) {
    logger.error("ensure journey WhatsApp template failed", { code: error?.code });
    throw new AppError("INTERNAL_ERROR", "Journey WhatsApp template could not be created.");
  }
  return data.id as string;
}

async function ensureRule(
  institutionId: string,
  journey: WhatsAppJourneyDefinition,
  templateId: string,
  config: {
    delaySeconds: number;
    maxFollowUps: number;
    officeHoursOnly: boolean;
    officeHoursStart: number;
    officeHoursEnd: number;
    enabled: boolean;
  },
): Promise<string> {
  // Lead Ops managers already have authenticated RLS write on automation rules.
  // QA/prod often revoke broad service_role DML on this table — match default-rule install.
  const supabase = await createAuthenticatedServerClient();
  const installKey = journeyRuleInstallKey(journey.key);
  const conditions: Record<string, unknown> = {
    default_rule_key: installKey,
    [WHATSAPP_JOURNEY_CONDITION_KEY]: journey.key,
    [WHATSAPP_JOURNEY_CANCEL_ON_REPLY_KEY]: journey.cancelOnInboundReply,
    [WHATSAPP_JOURNEY_MAX_FOLLOW_UPS_KEY]: config.maxFollowUps,
    [WHATSAPP_JOURNEY_OFFICE_HOURS_ONLY_KEY]: config.officeHoursOnly,
    [WHATSAPP_JOURNEY_OFFICE_START_KEY]: config.officeHoursStart,
    [WHATSAPP_JOURNEY_OFFICE_END_KEY]: config.officeHoursEnd,
    [WHATSAPP_JOURNEY_CATEGORY_KEY]: journey.messageCategory,
  };
  if (journey.eventType === "REMINDER_DUE") {
    conditions.reminder_kind = "FOLLOW_UP";
  }

  const { data: existing } = await supabase
    .from("admission_automation_rules")
    .select("id")
    .eq("institution_id", institutionId)
    .contains("conditions", { default_rule_key: installKey })
    .maybeSingle();

  if (existing?.id) {
    const { error: updateError } = await supabase
      .from("admission_automation_rules")
      .update({
        name: `Journey · ${journey.name}`,
        event_type: journey.eventType,
        enabled: config.enabled,
        channel: journey.channel,
        template_id: templateId,
        recipient_type: journey.recipientType,
        conditions,
        delay_seconds: config.delaySeconds,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .eq("institution_id", institutionId);
    if (updateError) {
      logger.error("ensure journey rule update failed", { code: updateError.code });
      throw new AppError("INTERNAL_ERROR", "Journey automation rule could not be updated.");
    }
    return existing.id as string;
  }

  const { data, error } = await supabase
    .from("admission_automation_rules")
    .insert({
      institution_id: institutionId,
      name: `Journey · ${journey.name}`,
      event_type: journey.eventType,
      enabled: config.enabled,
      channel: journey.channel,
      template_id: templateId,
      recipient_type: journey.recipientType,
      conditions,
      delay_seconds: config.delaySeconds,
    })
    .select("id")
    .single();
  if (error || !data) {
    logger.error("ensure journey rule failed", { code: error?.code });
    throw new AppError("INTERNAL_ERROR", "Journey automation rule could not be created.");
  }
  return data.id as string;
}

export async function ensureWhatsAppJourneyCatalogInstalled(
  ctx?: AdmissionsAccessContext,
): Promise<{ installed: number }> {
  requireConfigured();
  const auth = ctx ?? (await requireAdmissionsLeadOpsManager());
  const institutionId = auth.session.user.institution_id;
  const service = createServiceRoleClient();
  let installed = 0;

  for (const journey of WHATSAPP_JOURNEY_CATALOG) {
    const { data: existing } = await service
      .from("admission_whatsapp_journey_configs")
      .select("id, template_id, delay_seconds, max_follow_ups, office_hours_only, office_hours_start, office_hours_end, enabled")
      .eq("institution_id", institutionId)
      .eq("journey_key", journey.key)
      .maybeSingle();

    const templateId =
      (existing?.template_id as string | null) ??
      (await ensureTemplate(institutionId, journey));
    const delaySeconds = Number(existing?.delay_seconds ?? journey.defaultDelaySeconds);
    const maxFollowUps = Number(existing?.max_follow_ups ?? journey.defaultMaxFollowUps);
    const officeHoursOnly = existing?.office_hours_only ?? true;
    const officeHoursStart = Number(existing?.office_hours_start ?? 9);
    const officeHoursEnd = Number(existing?.office_hours_end ?? 18);
    const enabled = existing?.enabled === true;

    const ruleId = await ensureRule(institutionId, journey, templateId, {
      delaySeconds,
      maxFollowUps,
      officeHoursOnly: Boolean(officeHoursOnly),
      officeHoursStart,
      officeHoursEnd,
      enabled,
    });

    if (!existing?.id) {
      await service.from("admission_whatsapp_journey_configs").insert({
        institution_id: institutionId,
        journey_key: journey.key,
        enabled: false,
        template_id: templateId,
        delay_seconds: journey.defaultDelaySeconds,
        max_follow_ups: journey.defaultMaxFollowUps,
        office_hours_only: true,
        office_hours_start: 9,
        office_hours_end: 18,
        automation_rule_id: ruleId,
        updated_by: auth.session.user.id,
      });
      installed += 1;
    } else {
      await service
        .from("admission_whatsapp_journey_configs")
        .update({
          template_id: templateId,
          automation_rule_id: ruleId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
        .eq("institution_id", institutionId);
    }
  }

  return { installed };
}

export async function listWhatsAppJourneys(): Promise<WhatsAppJourneyView[]> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  await ensureWhatsAppJourneyCatalogInstalled(ctx);

  const supabase = await createAuthenticatedServerClient();
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  const { data: configs } = await supabase
    .from("admission_whatsapp_journey_configs")
    .select("*")
    .eq("institution_id", institutionId);
  const byKey = new Map((configs ?? []).map((row) => [row.journey_key as string, row]));

  const templateIds = [
    ...new Set(
      (configs ?? [])
        .map((c) => c.template_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const templatesById = new Map<string, { name: string; whatsapp_template_name: string | null; active: boolean; channel: string }>();
  if (templateIds.length > 0) {
    const { data: templates } = await service
      .from("admission_communication_templates")
      .select("id, name, whatsapp_template_name, active, channel")
      .eq("institution_id", institutionId)
      .in("id", templateIds);
    for (const t of templates ?? []) {
      templatesById.set(t.id as string, t as never);
    }
  }

  const ruleIds = [
    ...new Set(
      (configs ?? [])
        .map((c) => c.automation_rule_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const rulesById = new Map<string, { enabled: boolean }>();
  if (ruleIds.length > 0) {
    const { data: rules } = await supabase
      .from("admission_automation_rules")
      .select("id, enabled")
      .eq("institution_id", institutionId)
      .in("id", ruleIds);
    for (const r of rules ?? []) rulesById.set(r.id as string, { enabled: Boolean(r.enabled) });
  }

  const views: WhatsAppJourneyView[] = [];
  for (const definition of WHATSAPP_JOURNEY_CATALOG) {
    const row = byKey.get(definition.key);
    const template = row?.template_id ? templatesById.get(row.template_id as string) : null;
    const rule = row?.automation_rule_id ? rulesById.get(row.automation_rule_id as string) : null;
    const config: WhatsAppJourneyConfigRow = {
      id: (row?.id as string | null) ?? null,
      journey_key: definition.key,
      enabled: row?.enabled === true,
      template_id: (row?.template_id as string | null) ?? null,
      delay_seconds: Number(row?.delay_seconds ?? definition.defaultDelaySeconds),
      max_follow_ups: Number(row?.max_follow_ups ?? definition.defaultMaxFollowUps),
      office_hours_only: row?.office_hours_only ?? true,
      office_hours_start: Number(row?.office_hours_start ?? 9),
      office_hours_end: Number(row?.office_hours_end ?? 18),
      automation_rule_id: (row?.automation_rule_id as string | null) ?? null,
      last_error_summary: (row?.last_error_summary as string | null) ?? null,
      updated_at: (row?.updated_at as string | null) ?? null,
    };

    let pendingJobs = 0;
    if (config.automation_rule_id) {
      const { data: pendingRows } = await selectWithOptionalScope(
        (cols) =>
          service
            .from("admission_communication_jobs")
            .select(cols)
            .eq("institution_id", institutionId)
            .eq("rule_id", config.automation_rule_id)
            .eq("status", "PENDING")
            .limit(500),
        "id",
      );
      const visiblePending = await filterVisibleRows(
        (pendingRows ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
        scopeCtx,
        service,
      );
      pendingJobs = visiblePending.length;
    }

    const enableBlockers: string[] = [];
    if (definition.channel === "WHATSAPP") {
      if (!template?.whatsapp_template_name) {
        enableBlockers.push("Map an approved Meta template name on the journey template.");
      } else if (!isApprovedWhatsAppTemplateName(template.whatsapp_template_name)) {
        enableBlockers.push("WhatsApp template name is invalid.");
      }
      if (template && !template.active) {
        enableBlockers.push("Activate the WhatsApp template before enabling this journey.");
      }
      const { enabled, config: channelConfig } = await loadCommunicationChannelSecrets(
        institutionId,
        "WHATSAPP",
      );
      const security = parseWhatsAppChannelSecurityConfig(channelConfig);
      if (!enabled) enableBlockers.push("WhatsApp channel is disabled.");
      if (!security.liveEnabled) {
        enableBlockers.push(
          "Live sending is off. This journey can still be scheduled, but messages stay blocked until live sending is approved.",
        );
      }
    }

    views.push({
      definition,
      config,
      templateName: template?.name ?? null,
      templateHasMetaName: Boolean(template?.whatsapp_template_name),
      pendingJobs,
      ruleEnabled: rule?.enabled === true,
      canEnable: enableBlockers.length === 0 || definition.channel === "EMAIL",
      enableBlockers: definition.channel === "EMAIL" ? [] : enableBlockers.filter((b) => !b.includes("Live sending is off")),
    });
  }
  return views;
}

export async function updateWhatsAppJourneyConfig(input: {
  journeyKey: string;
  enabled?: boolean;
  templateId?: string | null;
  delaySeconds?: number;
  maxFollowUps?: number;
  officeHoursOnly?: boolean;
  officeHoursStart?: number;
  officeHoursEnd?: number;
}): Promise<void> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  if (!isWhatsAppJourneyKey(input.journeyKey)) {
    throw new AppError("VALIDATION_ERROR", "Unknown WhatsApp journey.");
  }
  const journey = getWhatsAppJourney(input.journeyKey)!;
  await ensureWhatsAppJourneyCatalogInstalled(ctx);
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();

  const { data: existing } = await service
    .from("admission_whatsapp_journey_configs")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("journey_key", input.journeyKey)
    .maybeSingle();
  if (!existing) throw new AppError("NOT_FOUND", "Journey config was not found.");

  const next = {
    enabled: input.enabled ?? Boolean(existing.enabled),
    template_id:
      input.templateId === undefined
        ? (existing.template_id as string | null)
        : input.templateId,
    delay_seconds: input.delaySeconds ?? Number(existing.delay_seconds),
    max_follow_ups: input.maxFollowUps ?? Number(existing.max_follow_ups),
    office_hours_only: input.officeHoursOnly ?? Boolean(existing.office_hours_only),
    office_hours_start: input.officeHoursStart ?? Number(existing.office_hours_start),
    office_hours_end: input.officeHoursEnd ?? Number(existing.office_hours_end),
  };

  if (next.delay_seconds < 0 || next.delay_seconds > 604800) {
    throw new AppError("VALIDATION_ERROR", "Delay must be between 0 and 7 days.");
  }
  if (next.max_follow_ups < 0 || next.max_follow_ups > 10) {
    throw new AppError("VALIDATION_ERROR", "Max follow-ups must be between 0 and 10.");
  }
  if (
    next.office_hours_start < 0 ||
    next.office_hours_end > 24 ||
    next.office_hours_start >= next.office_hours_end
  ) {
    throw new AppError("VALIDATION_ERROR", "Office hours window is invalid.");
  }

  if (next.enabled && journey.channel === "WHATSAPP") {
    if (!next.template_id) {
      throw new AppError("VALIDATION_ERROR", "Select a WhatsApp template before enabling.");
    }
    const { data: template } = await service
      .from("admission_communication_templates")
      .select("id, active, channel, whatsapp_template_name")
      .eq("id", next.template_id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!template || template.channel !== "WHATSAPP") {
      throw new AppError("VALIDATION_ERROR", "Journey template must be a WhatsApp template.");
    }
    if (!template.active) {
      throw new AppError("VALIDATION_ERROR", "Activate the WhatsApp template before enabling.");
    }
    if (!isApprovedWhatsAppTemplateName(template.whatsapp_template_name)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Set an approved Meta WhatsApp template name before enabling this journey.",
      );
    }
  }

  const templateId = (next.template_id as string | null) ?? (await ensureTemplate(institutionId, journey));
  const ruleId = await ensureRule(institutionId, journey, templateId, {
    delaySeconds: next.delay_seconds,
    maxFollowUps: next.max_follow_ups,
    officeHoursOnly: next.office_hours_only,
    officeHoursStart: next.office_hours_start,
    officeHoursEnd: next.office_hours_end,
    enabled: next.enabled,
  });

  const { error } = await service
    .from("admission_whatsapp_journey_configs")
    .update({
      enabled: next.enabled,
      template_id: templateId,
      delay_seconds: next.delay_seconds,
      max_follow_ups: next.max_follow_ups,
      office_hours_only: next.office_hours_only,
      office_hours_start: next.office_hours_start,
      office_hours_end: next.office_hours_end,
      automation_rule_id: ruleId,
      last_error_summary: null,
      updated_by: ctx.session.user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", existing.id)
    .eq("institution_id", institutionId);
  if (error) throw new AppError("INTERNAL_ERROR", "Journey could not be updated.");

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: next.enabled ? "WHATSAPP_JOURNEY_ENABLED" : "WHATSAPP_JOURNEY_UPDATED",
    entityType: "ADMISSION_WHATSAPP_JOURNEY",
    entityId: existing.id as string,
    after: { journeyKey: input.journeyKey, enabled: next.enabled },
  });
}

export async function previewWhatsAppJourney(journeyKey: string): Promise<{
  journeyKey: string;
  audience: string;
  channel: string;
  eventType: string;
  delaySeconds: number;
  maxFollowUps: number;
  officeHoursOnly: boolean;
  cancelOnInboundReply: boolean;
  enabled: boolean;
  notes: string[];
}> {
  requireConfigured();
  await requireAdmissionsLeadOpsManager();
  const journey = getWhatsAppJourney(journeyKey);
  if (!journey) throw new AppError("NOT_FOUND", "Unknown journey.");
  const views = await listWhatsAppJourneys();
  const view = views.find((v) => v.definition.key === journey.key);
  const notes = [
    "Journeys stay disabled until an Admissions manager enables them.",
    "Student WhatsApp messages still require the channel, live sending, and consent at send time.",
    "Internal counsellor journeys use email.",
    ...(view?.enableBlockers ?? []),
  ];
  return {
    journeyKey: journey.key,
    audience: journey.audience,
    channel: journey.channel,
    eventType: journey.eventType,
    delaySeconds: view?.config.delay_seconds ?? journey.defaultDelaySeconds,
    maxFollowUps: view?.config.max_follow_ups ?? journey.defaultMaxFollowUps,
    officeHoursOnly: view?.config.office_hours_only ?? true,
    cancelOnInboundReply: journey.cancelOnInboundReply,
    enabled: view?.config.enabled === true,
    notes,
  };
}

/**
 * Pre-enqueue gates for WhatsApp automation jobs (consent, channel, live, template, caps, office hours).
 * Returns adjusted delaySeconds or a skip reason.
 */
export async function evaluateWhatsAppAutomationEnqueue(input: {
  institutionId: string;
  channel: "WHATSAPP" | "EMAIL";
  leadId?: string | null;
  templateId: string;
  ruleId?: string | null;
  conditions: Record<string, unknown>;
  delaySeconds: number;
}): Promise<{ ok: true; delaySeconds: number } | { ok: false; reason: string }> {
  if (input.channel !== "WHATSAPP") {
    return { ok: true, delaySeconds: input.delaySeconds };
  }

  const journeyKey =
    typeof input.conditions[WHATSAPP_JOURNEY_CONDITION_KEY] === "string"
      ? String(input.conditions[WHATSAPP_JOURNEY_CONDITION_KEY])
      : null;
  const category =
    typeof input.conditions[WHATSAPP_JOURNEY_CATEGORY_KEY] === "string"
      ? String(input.conditions[WHATSAPP_JOURNEY_CATEGORY_KEY])
      : null;
  if (category === "MARKETING_SENSITIVE") {
    return { ok: false, reason: "Marketing-classified WhatsApp journeys are blocked." };
  }
  if (category === "MARKETING") {
    return { ok: false, reason: "Marketing WhatsApp messages must not use utility automation." };
  }

  const service = createServiceRoleClient();
  const journey = journeyKey ? getWhatsAppJourney(journeyKey) : null;
  if (input.leadId && journey) {
    const { data: lead } = await service
      .from("admission_leads")
      .select("id, status, institution_id")
      .eq("id", input.leadId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
    if (!lead) {
      return { ok: false, reason: "Lead not found in this institution." };
    }
    if (
      !isLeadStatusEligibleForJourney({
        leadStatus: lead.status as string,
        messageCategory: journey.messageCategory,
        audience: journey.audience,
      })
    ) {
      return { ok: false, reason: `Lead status ${lead.status} is not eligible for this journey.` };
    }
  }

  const { data: template } = await service
    .from("admission_communication_templates")
    .select("id, active, whatsapp_template_name, channel")
    .eq("id", input.templateId)
    .eq("institution_id", input.institutionId)
    .maybeSingle();
  if (!template || template.channel !== "WHATSAPP" || !template.active) {
    return { ok: false, reason: "WhatsApp template missing or inactive." };
  }
  if (!isApprovedWhatsAppTemplateName(template.whatsapp_template_name)) {
    return { ok: false, reason: "WhatsApp template name is not approved/valid." };
  }

  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
    input.institutionId,
    "WHATSAPP",
  );
  const security = parseWhatsAppChannelSecurityConfig(config);
  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  const phoneNumberId =
    security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";
  const { evaluateWhatsAppQaDiagnosticOnlyOutbound } = await import(
    "@/server/services/admissions/communications/whatsapp-qa-diagnostic-only"
  );
  const qaGate = evaluateWhatsAppQaDiagnosticOnlyOutbound({
    isSessionMessage: false,
    triggerSource: "AUTOMATION",
    templateCode: null,
    phoneNumberId,
    recipientMobile: null,
  });
  if (!qaGate.allowed) {
    return { ok: false, reason: qaGate.message };
  }
  const consentStatus = await loadWhatsAppConsentStatus({
    institutionId: input.institutionId,
    leadId: input.leadId ?? null,
  });
  const gate = evaluateWhatsAppSendGate({
    channelEnabled: enabled,
    liveEnabled: security.liveEnabled,
    consentStatus,
    hasAccessToken: Boolean(accessToken),
    hasPhoneNumberId: Boolean(phoneNumberId),
  });
  if (!gate.allowed) {
    return { ok: false, reason: gate.message };
  }

  const maxFollowUps = Number(input.conditions[WHATSAPP_JOURNEY_MAX_FOLLOW_UPS_KEY] ?? 1);
  // Count by the matched rule id — avoids service_role SELECT on automation_rules.
  if (journeyKey && input.leadId && input.ruleId && maxFollowUps >= 0) {
    const { count: journeyCount } = await service
      .from("admission_communication_jobs")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", input.institutionId)
      .eq("lead_id", input.leadId)
      .eq("channel", "WHATSAPP")
      .eq("rule_id", input.ruleId)
      .in("status", ["PENDING", "PROCESSING", "SENT", "DELIVERED", "READ"]);
    if ((journeyCount ?? 0) >= maxFollowUps) {
      return { ok: false, reason: "Maximum follow-ups for this WhatsApp journey reached." };
    }
  }

  const officeHoursOnly = Boolean(input.conditions[WHATSAPP_JOURNEY_OFFICE_HOURS_ONLY_KEY] ?? true);
  const startHour = Number(input.conditions[WHATSAPP_JOURNEY_OFFICE_START_KEY] ?? 9);
  const endHour = Number(input.conditions[WHATSAPP_JOURNEY_OFFICE_END_KEY] ?? 18);
  const tz = await institutionTimezone(input.institutionId);
  const officeDelay = delaySecondsUntilOfficeHours({
    timeZone: tz,
    startHour,
    endHour,
    officeHoursOnly,
  });

  return { ok: true, delaySeconds: Math.max(input.delaySeconds, 0) + officeDelay };
}

export async function cancelWhatsAppJourneyJobsForLead(input: {
  institutionId: string;
  leadId: string;
  reason: string;
  replySensitiveOnly?: boolean;
  journeyKeys?: readonly string[];
}): Promise<number> {
  const service = createServiceRoleClient();
  const { data, error } = await service.rpc("admissions_cancel_whatsapp_journey_jobs", {
    p_institution_id: input.institutionId,
    p_lead_id: input.leadId,
    p_reason: input.reason,
    p_cancel_reply_sensitive_only: input.replySensitiveOnly === true,
    p_journey_keys: input.journeyKeys?.length ? [...input.journeyKeys] : null,
  });
  if (error) {
    // Migration may not be applied yet in some environments — fall back to no-op soft path.
    logger.error("cancel WhatsApp journey jobs failed", { code: error.code });
    return 0;
  }
  return typeof data === "number" ? data : Number(data ?? 0);
}

export async function cancelWhatsAppJourneysForLifecycleEvent(input: {
  institutionId: string;
  leadId: string | null;
  eventType: string;
}): Promise<number> {
  if (!input.leadId) return 0;
  const matching = WHATSAPP_JOURNEY_CATALOG.filter((j) =>
    (j.cancelOnEvents as readonly string[]).includes(input.eventType),
  );
  if (matching.length === 0) return 0;
  return cancelWhatsAppJourneyJobsForLead({
    institutionId: input.institutionId,
    leadId: input.leadId,
    reason: `LIFECYCLE_${input.eventType}`,
    replySensitiveOnly: false,
    journeyKeys: matching.map((j) => j.key),
  });
}

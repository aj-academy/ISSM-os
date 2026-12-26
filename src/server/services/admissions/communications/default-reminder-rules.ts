import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_DEFAULT_REMINDER_RULES,
  missingDefaultReminderRules,
  reminderRuleKey,
} from "@/lib/admissions/communications/default-reminder-rules";
import { normalizeAutomationRuleConditions } from "@/lib/admissions/communications/policy";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { ensureDefaultAdmissionsTemplates } from "@/server/services/admissions/communications/default-templates";
import type { RoleCode } from "@/types/roles";

export type EnsureDefaultReminderRulesResult = {
  /** `KIND:offsetMinutes` keys of rules created by this call. */
  created: string[];
  /** Keys that already had a REMINDER_DUE rule (kept untouched). */
  existing: string[];
  /** Keys skipped because their email template is missing or deactivated. */
  skipped: string[];
};

/**
 * Installs the default MET (ASSESSMENT), interview, and offer-expiry
 * REMINDER_DUE rules (T−24h / T−2h for MET & PI; T−3d / T−1d for offers),
 * emailing the applicant.
 *
 * Idempotent: a rule counts as present when any REMINDER_DUE rule already has
 * the same reminder kind + offset, so staff edits, renames and deactivation
 * are never overwritten or duplicated. Installs the default templates first.
 * No scheduler is created — rules are picked up by the existing
 * domain-event worker (planReminders / fireDueReminders).
 */
export async function ensureDefaultAdmissionsReminderRules(
  institutionId: string,
): Promise<EnsureDefaultReminderRulesResult> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const ctx = await requireAdmissionsLeadOpsManager();
  const scopedInstitutionId = resolveInstitutionId(ctx.session.user.institution_id, institutionId);

  await ensureDefaultAdmissionsTemplates(scopedInstitutionId);

  const supabase = await createAuthenticatedServerClient();

  const { data: ruleRows, error: ruleError } = await supabase
    .from("admission_automation_rules")
    .select("conditions")
    .eq("institution_id", scopedInstitutionId)
    .eq("event_type", "REMINDER_DUE");
  if (ruleError) {
    logger.error("ensureDefaultAdmissionsReminderRules rules lookup failed", { code: ruleError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const existingConditions = (ruleRows ?? []).map(
    (row) => row.conditions as Record<string, unknown> | null,
  );
  const missing = missingDefaultReminderRules(existingConditions);
  const missingKeys = new Set(missing.map((rule) => reminderRuleKey(rule.kind, rule.offsetMinutes)));

  const created: string[] = [];
  const skipped: string[] = [];
  const existing = ADMISSION_DEFAULT_REMINDER_RULES.map((rule) =>
    reminderRuleKey(rule.kind, rule.offsetMinutes),
  ).filter((key) => !missingKeys.has(key));

  if (missing.length > 0) {
    const { data: templateRows, error: templateError } = await supabase
      .from("admission_communication_templates")
      .select("id, code")
      .eq("institution_id", scopedInstitutionId)
      .eq("channel", "EMAIL")
      .eq("active", true)
      .in("code", [...new Set(missing.map((rule) => rule.templateCode))]);
    if (templateError) {
      logger.error("ensureDefaultAdmissionsReminderRules template lookup failed", {
        code: templateError.code,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    const templateIdByCode = new Map((templateRows ?? []).map((row) => [String(row.code), String(row.id)]));

    for (const rule of missing) {
      const key = reminderRuleKey(rule.kind, rule.offsetMinutes);
      const templateId = templateIdByCode.get(rule.templateCode);
      if (!templateId) {
        skipped.push(key);
        continue;
      }
      const normalized = normalizeAutomationRuleConditions({
        eventType: "REMINDER_DUE",
        channel: "EMAIL",
        recipientType: "APPLICANT",
        conditions: { reminder_kind: rule.kind, reminder_offset_minutes: rule.offsetMinutes },
      });
      if (!normalized.ok) {
        logger.error("Default admissions reminder rule failed validation", { key });
        skipped.push(key);
        continue;
      }
      const { error } = await supabase.from("admission_automation_rules").insert({
        institution_id: scopedInstitutionId,
        name: rule.name,
        event_type: "REMINDER_DUE",
        channel: "EMAIL",
        template_id: templateId,
        recipient_type: "APPLICANT",
        conditions: normalized.conditions,
        delay_seconds: 0,
        enabled: true,
        created_by: ctx.session.user.id,
        updated_by: ctx.session.user.id,
      });
      if (error) {
        logger.error("ensureDefaultAdmissionsReminderRules insert failed", { code: error.code });
        throw new AppError("INTERNAL_ERROR");
      }
      created.push(key);
    }
  }

  if (created.length > 0) {
    await writeAuditLog({
      institutionId: scopedInstitutionId,
      actorUserId: ctx.session.user.id,
      actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
      action: "COMMUNICATION_DEFAULT_REMINDER_RULES_INSTALLED",
      entityType: "ADMISSION_AUTOMATION_RULE",
      entityId: scopedInstitutionId,
      after: { created },
    });
  }

  return { created, existing, skipped };
}
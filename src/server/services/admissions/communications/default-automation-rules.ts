import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_DEFAULT_AUTOMATION_RULES,
  missingDefaultAutomationRules,
} from "@/lib/admissions/communications/default-automation-rules";
import { normalizeAutomationRuleConditions } from "@/lib/admissions/communications/policy";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { ensureDefaultAdmissionsTemplates } from "@/server/services/admissions/communications/default-templates";
import type { RoleCode } from "@/types/roles";

export type EnsureDefaultAutomationRulesResult = {
  created: string[];
  existing: string[];
  skipped: string[];
};

/**
 * Installs approved Phase-1 P0 event→EMAIL rules for an institution.
 * Idempotent via conditions.default_rule_key — never overwrites staff edits.
 */
export async function ensureDefaultAdmissionsAutomationRules(
  institutionId: string,
): Promise<EnsureDefaultAutomationRulesResult> {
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
    .eq("institution_id", scopedInstitutionId);
  if (ruleError) {
    logger.error("ensureDefaultAdmissionsAutomationRules lookup failed", { code: ruleError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const existingKeys = new Set<string>();
  for (const row of ruleRows ?? []) {
    const conditions = row.conditions as Record<string, unknown> | null;
    const key = conditions?.default_rule_key;
    if (typeof key === "string" && key.trim()) existingKeys.add(key.trim());
  }

  const missing = missingDefaultAutomationRules(existingKeys);
  const created: string[] = [];
  const skipped: string[] = [];
  const existing = ADMISSION_DEFAULT_AUTOMATION_RULES.map((r) => r.key).filter((k) =>
    existingKeys.has(k),
  );

  if (missing.length === 0) {
    return { created, existing, skipped };
  }

  const { data: templateRows, error: templateError } = await supabase
    .from("admission_communication_templates")
    .select("id, code")
    .eq("institution_id", scopedInstitutionId)
    .eq("channel", "EMAIL")
    .eq("active", true)
    .in("code", [...new Set(missing.map((rule) => rule.templateCode))]);
  if (templateError) {
    logger.error("ensureDefaultAdmissionsAutomationRules template lookup failed", {
      code: templateError.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  const templateIdByCode = new Map((templateRows ?? []).map((row) => [String(row.code), String(row.id)]));

  for (const rule of missing) {
    const templateId = templateIdByCode.get(rule.templateCode);
    if (!templateId) {
      skipped.push(rule.key);
      continue;
    }
    const normalized = normalizeAutomationRuleConditions({
      eventType: rule.eventType,
      channel: "EMAIL",
      recipientType: rule.recipientType,
      conditions: { ...rule.conditions, default_rule_key: rule.key },
    });
    if (!normalized.ok) {
      skipped.push(rule.key);
      continue;
    }
    const { error } = await supabase.from("admission_automation_rules").insert({
      institution_id: scopedInstitutionId,
      name: rule.name,
      event_type: rule.eventType,
      channel: "EMAIL",
      template_id: templateId,
      recipient_type: rule.recipientType,
      conditions: normalized.conditions,
      delay_seconds: rule.delaySeconds ?? 0,
      enabled: rule.enabled ?? true,
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    });
    if (error) {
      if (error.code === "23505") {
        existing.push(rule.key);
        continue;
      }
      logger.error("ensureDefaultAdmissionsAutomationRules insert failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    created.push(rule.key);
  }

  if (created.length > 0) {
    await writeAuditLog({
      institutionId: scopedInstitutionId,
      actorUserId: ctx.session.user.id,
      actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
      action: "COMMUNICATION_DEFAULT_AUTOMATION_RULES_INSTALLED",
      entityType: "ADMISSION_AUTOMATION_RULE",
      entityId: scopedInstitutionId,
      after: { created },
    });
  }

  return { created, existing, skipped };
}

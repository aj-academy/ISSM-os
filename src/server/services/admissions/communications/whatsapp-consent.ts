import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  WHATSAPP_CONSENT_SOURCES,
  WHATSAPP_CONSENT_STATUSES,
  type WhatsAppConsentSource,
  type WhatsAppConsentStatus,
} from "@/lib/admissions/communications/whatsapp-security";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { RoleCode } from "@/types/roles";

export type AdmissionWhatsAppConsent = {
  id: string;
  institution_id: string;
  lead_id: string;
  status: WhatsAppConsentStatus;
  source: WhatsAppConsentSource;
  evidence: string | null;
  consented_at: string | null;
  opted_out_at: string | null;
  /** Separate marketing opt-in. MARKETING templates require GRANTED. */
  marketing_status?: WhatsAppConsentStatus | null;
  marketing_consented_at?: string | null;
  marketing_opted_out_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type WhatsAppConsentBundle = {
  status: WhatsAppConsentStatus | null;
  marketingStatus: WhatsAppConsentStatus | null;
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function normalizeStatus(value: string): WhatsAppConsentStatus {
  if (WHATSAPP_CONSENT_STATUSES.includes(value as WhatsAppConsentStatus)) {
    return value as WhatsAppConsentStatus;
  }
  throw new AppError("VALIDATION_ERROR", "Invalid WhatsApp consent status.");
}

function normalizeSource(value: string): WhatsAppConsentSource {
  if (WHATSAPP_CONSENT_SOURCES.includes(value as WhatsAppConsentSource)) {
    return value as WhatsAppConsentSource;
  }
  throw new AppError("VALIDATION_ERROR", "Invalid WhatsApp consent source.");
}

function asConsentStatus(value: unknown): WhatsAppConsentStatus | null {
  if (typeof value !== "string") return null;
  if (!WHATSAPP_CONSENT_STATUSES.includes(value as WhatsAppConsentStatus)) return null;
  return value as WhatsAppConsentStatus;
}

/** Service-role read for workers — never expose secrets; returns null when unset. */
export async function loadWhatsAppConsentStatus(input: {
  institutionId: string;
  leadId: string | null | undefined;
}): Promise<WhatsAppConsentStatus | null> {
  const bundle = await loadWhatsAppConsentBundle(input);
  return bundle.status;
}

/** Service + marketing consent for send gates. */
export async function loadWhatsAppConsentBundle(input: {
  institutionId: string;
  leadId: string | null | undefined;
}): Promise<WhatsAppConsentBundle> {
  if (!input.leadId) return { status: null, marketingStatus: null };
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_whatsapp_consent")
    .select("status, marketing_status")
    .eq("institution_id", input.institutionId)
    .eq("lead_id", input.leadId)
    .maybeSingle();
  if (error) {
    logger.error("loadWhatsAppConsentBundle failed", { code: error.code });
    throw new Error(`WHATSAPP_CONSENT_LOAD_FAILED:${error.code ?? "UNKNOWN"}`);
  }
  return {
    status: asConsentStatus(data?.status),
    marketingStatus: asConsentStatus(data?.marketing_status) ?? "UNKNOWN",
  };
}

export async function getWhatsAppConsentForLead(
  leadId: string,
): Promise<AdmissionWhatsAppConsent | null> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (!ctx.canManageLeadOps && !ctx.canManageLeads) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_whatsapp_consent")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("lead_id", leadId)
    .maybeSingle();
  if (error) {
    logger.error("getWhatsAppConsentForLead failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data as AdmissionWhatsAppConsent | null) ?? null;
}

/**
 * Upsert durable consent/opt-out evidence for a lead in the caller's institution.
 * OPTED_OUT sets opted_out_at; GRANTED sets consented_at.
 */
export async function upsertWhatsAppConsent(input: {
  leadId: string;
  status: WhatsAppConsentStatus | string;
  source: WhatsAppConsentSource | string;
  evidence?: string | null;
  /** Optional explicit marketing consent. STOP/service OPTED_OUT always forces marketing OPTED_OUT. */
  marketingStatus?: WhatsAppConsentStatus | string | null;
}): Promise<AdmissionWhatsAppConsent> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (!ctx.canManageLeadOps && !ctx.canManageLeads) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  const institutionId = ctx.session.user.institution_id;
  const status = normalizeStatus(String(input.status));
  const source = normalizeSource(String(input.source));
  const evidence =
    typeof input.evidence === "string" && input.evidence.trim()
      ? input.evidence.trim().slice(0, 2000)
      : null;
  const marketingStatus =
    status === "OPTED_OUT"
      ? ("OPTED_OUT" as const)
      : input.marketingStatus != null && String(input.marketingStatus).trim()
        ? normalizeStatus(String(input.marketingStatus))
        : null;

  const supabase = await createAuthenticatedServerClient();
  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("id")
    .eq("id", input.leadId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (leadError) {
    logger.error("upsertWhatsAppConsent lead lookup failed", { code: leadError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");

  const now = new Date().toISOString();
  const row: Record<string, unknown> = {
    institution_id: institutionId,
    lead_id: input.leadId,
    status,
    source,
    evidence,
    consented_at: status === "GRANTED" ? now : null,
    opted_out_at: status === "OPTED_OUT" ? now : null,
    updated_by: ctx.session.user.id,
    updated_at: now,
    created_by: ctx.session.user.id,
  };
  if (marketingStatus) {
    row.marketing_status = marketingStatus;
    row.marketing_consented_at = marketingStatus === "GRANTED" ? now : null;
    row.marketing_opted_out_at = marketingStatus === "OPTED_OUT" ? now : null;
  }

  const { data, error } = await supabase
    .from("admission_whatsapp_consent")
    .upsert(row, { onConflict: "institution_id,lead_id" })
    .select("*")
    .single();
  if (error) {
    logger.error("upsertWhatsAppConsent failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action:
      status === "OPTED_OUT"
        ? "WHATSAPP_OPT_OUT_RECORDED"
        : status === "GRANTED"
          ? "WHATSAPP_CONSENT_GRANTED"
          : "WHATSAPP_CONSENT_UPDATED",
    entityType: "ADMISSION_WHATSAPP_CONSENT",
    entityId: (data as AdmissionWhatsAppConsent).id,
    after: { lead_id: input.leadId, status, source },
  });

  if (status === "OPTED_OUT" || status === "DENIED") {
    const { cancelPendingWhatsAppJobsForLead } = await import(
      "@/server/services/admissions/communications/jobs"
    );
    const cancelled = await cancelPendingWhatsAppJobsForLead({
      institutionId,
      leadId: input.leadId,
      reason: status === "OPTED_OUT" ? "OPTED_OUT" : "CONSENT_DENIED",
    });
    if (cancelled > 0) {
      await writeAuditLog({
        institutionId,
        actorUserId: ctx.session.user.id,
        actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
        action: "WHATSAPP_PENDING_JOBS_CANCELLED",
        entityType: "ADMISSION_LEAD",
        entityId: input.leadId,
        after: { cancelled_count: cancelled, reason: status },
      });
    }
  }

  return data as AdmissionWhatsAppConsent;
}

/**
 * Service-role keyword opt-out from inbound WhatsApp (STOP / UNSUBSCRIBE).
 * Does not restore consent on later unrelated replies — only OPTED_OUT writes.
 * Cancels all pending WhatsApp jobs for the lead.
 */
export async function recordKeywordWhatsAppOptOut(input: {
  institutionId: string;
  leadId: string;
  evidence?: string | null;
}): Promise<AdmissionWhatsAppConsent> {
  const service = createServiceRoleClient();
  const now = new Date().toISOString();
  const row = {
    institution_id: input.institutionId,
    lead_id: input.leadId,
    status: "OPTED_OUT" as const,
    source: "KEYWORD_OPT_OUT" as const,
    evidence: (input.evidence ?? "STOP").slice(0, 2000),
    consented_at: null,
    opted_out_at: now,
    marketing_status: "OPTED_OUT" as const,
    marketing_consented_at: null,
    marketing_opted_out_at: now,
    updated_at: now,
    created_by: null,
    updated_by: null,
  };
  const { data, error } = await service
    .from("admission_whatsapp_consent")
    .upsert(row, { onConflict: "institution_id,lead_id" })
    .select("*")
    .single();
  if (error) {
    logger.error("recordKeywordWhatsAppOptOut failed", { code: error.code });
    throw new Error(`WHATSAPP_KEYWORD_OPT_OUT_FAILED:${error.code ?? "UNKNOWN"}`);
  }

  const { cancelPendingWhatsAppJobsForLead } = await import(
    "@/server/services/admissions/communications/jobs"
  );
  const cancelled = await cancelPendingWhatsAppJobsForLead({
    institutionId: input.institutionId,
    leadId: input.leadId,
    reason: "OPTED_OUT",
  });

  await writeAuditLog({
    institutionId: input.institutionId,
    actorUserId: null,
    actorRole: null,
    action: "WHATSAPP_OPT_OUT_RECORDED",
    entityType: "ADMISSION_WHATSAPP_CONSENT",
    entityId: (data as AdmissionWhatsAppConsent).id,
    after: {
      lead_id: input.leadId,
      status: "OPTED_OUT",
      source: "KEYWORD_OPT_OUT",
      cancelled_pending_jobs: cancelled,
    },
  });

  return data as AdmissionWhatsAppConsent;
}

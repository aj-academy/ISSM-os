import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import {
  evaluateOutboundConsent,
  type EmailConsentChannel,
  type EmailConsentPurpose,
  type EmailConsentRecord,
  type EmailConsentSource,
  type EmailConsentStatus,
} from "@/lib/email/consent-policy";
import type { EmailMessageClass } from "@/lib/email/message-class";
import { normalizeEmailAddress } from "@/lib/email/manual-composer-policy";
import { createServiceRoleClient } from "@/server/db/service-role-client";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function mapRow(row: Record<string, unknown>): EmailConsentRecord {
  return {
    purpose: row.purpose as EmailConsentPurpose,
    channel: (row.channel as EmailConsentChannel) ?? "EMAIL",
    status: row.status as EmailConsentStatus,
    source: row.source as EmailConsentSource,
    grantedAt: (row.granted_at as string | null) ?? null,
    revokedAt: (row.revoked_at as string | null) ?? null,
    evidenceRef: (row.evidence_ref as string | null) ?? null,
  };
}

export async function listEmailConsentsForRecipient(input: {
  institutionId: string;
  email?: string | null;
  leadId?: string | null;
  applicationId?: string | null;
  studentUserId?: string | null;
  employerId?: string | null;
}): Promise<EmailConsentRecord[]> {
  requireConfigured();
  const service = createServiceRoleClient();
  let query = service
    .from("institution_email_consents")
    .select(
      "purpose, channel, status, source, granted_at, revoked_at, evidence_ref, email_normalized, lead_id, application_id, student_user_id, employer_id",
    )
    .eq("institution_id", input.institutionId)
    .order("updated_at", { ascending: false })
    .limit(50);

  const email = input.email ? normalizeEmailAddress(input.email) : null;
  const leadId = input.leadId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.leadId)
    ? input.leadId
    : null;
  // Campaign dispatch supplies both email and leadId. Looking up only email
  // misses consent captured against the lead record.
  if (email && leadId) query = query.or(`email_normalized.eq.${email},lead_id.eq.${leadId}`);
  else if (email) query = query.eq("email_normalized", email);
  else if (leadId) query = query.eq("lead_id", leadId);
  else if (input.applicationId) query = query.eq("application_id", input.applicationId);
  else if (input.studentUserId) query = query.eq("student_user_id", input.studentUserId);
  else if (input.employerId) query = query.eq("employer_id", input.employerId);
  else return [];

  const { data, error } = await query;
  if (error) {
    if (error.code === "PGRST205" || error.message?.includes("institution_email_consents")) {
      // Migration not applied — treat as empty ledger (transactional still allowed by policy).
      return [];
    }
    logger.error("listEmailConsentsForRecipient failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => mapRow(row as Record<string, unknown>));
}

export async function assertRecipientMayReceiveEmail(input: {
  institutionId: string;
  messageClass: EmailMessageClass;
  email?: string | null;
  leadId?: string | null;
  applicationId?: string | null;
  studentUserId?: string | null;
  employerId?: string | null;
}): Promise<{ ok: true; snapshot: string } | { ok: false; reason: string }> {
  const records = await listEmailConsentsForRecipient(input);
  const decision = evaluateOutboundConsent({
    messageClass: input.messageClass,
    records,
  });
  if (!decision.allowed) return { ok: false, reason: decision.reason };
  const snapshot =
    input.messageClass === "TRANSACTIONAL"
      ? records.some((r) => r.status === "REVOKED")
        ? "TRANSACTIONAL_ALLOWED_NO_HARD_OPT_OUT"
        : "TRANSACTIONAL_DEFAULT_ALLOW"
      : "MARKETING_CONSENT_ACTIVE";
  return { ok: true, snapshot };
}

export async function recordEmailConsent(input: {
  institutionId: string;
  actorUserId: string;
  purpose: EmailConsentPurpose;
  status: EmailConsentStatus;
  source: EmailConsentSource;
  email?: string | null;
  leadId?: string | null;
  applicationId?: string | null;
  studentUserId?: string | null;
  employerId?: string | null;
  evidenceRef?: string | null;
  auditNote?: string | null;
}) {
  requireConfigured();
  const service = createServiceRoleClient();
  const now = new Date().toISOString();
  const { error } = await service.from("institution_email_consents").insert({
    institution_id: input.institutionId,
    channel: "EMAIL",
    purpose: input.purpose,
    status: input.status,
    source: input.source,
    email_normalized: input.email ? normalizeEmailAddress(input.email) : null,
    lead_id: input.leadId ?? null,
    application_id: input.applicationId ?? null,
    student_user_id: input.studentUserId ?? null,
    employer_id: input.employerId ?? null,
    granted_at: input.status === "GRANTED" ? now : null,
    revoked_at: input.status === "REVOKED" ? now : null,
    evidence_ref: input.evidenceRef ?? null,
    captured_by_user_id: input.actorUserId,
    audit_note: input.auditNote ?? null,
  });
  if (error) {
    if (error.code === "PGRST205" || error.message?.includes("institution_email_consents")) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Email consent is not available yet. Contact your administrator.",
      );
    }
    logger.error("recordEmailConsent failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}

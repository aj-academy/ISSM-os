import "server-only";

import { plainTextBodyToEmailHtml } from "@/lib/email/institution-email-layout";
import { filterDeliverableOutboundRecipients } from "@/lib/email/outbound-recipient-policy";
import { prepareInstitutionEmail } from "@/lib/email/prepare-institution-email";
import { formatTemplateDateTime } from "@/lib/admissions/domain-event-policy";
import {
  parseVendorAckSettings,
  type VendorAckSettings,
} from "@/lib/admissions/vendor-acknowledgement";
import { createEmailProvider } from "@/server/services/email/create-email-provider";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { logger } from "@/lib/logger/logger";

/**
 * Phase 1B vendor operational alerts (exceptions only — never per-lead success).
 * Uses existing integration acknowledgement recipients, then vendor.contact_email.
 */

type RecipientResolution = {
  toEmails: string[];
  vendorName: string;
  integrationName: string;
  timezone: string | null;
};

async function resolveVendorAlertRecipients(
  institutionId: string,
  integrationId: string | null | undefined,
): Promise<RecipientResolution | null> {
  const service = createServiceRoleClient();
  let settings: VendorAckSettings | null = null;
  let vendorId: string | null = null;
  let vendorName = "Partner";
  let integrationName = "Integration";
  let timezone: string | null = null;

  const { data: institution } = await service
    .from("institutions")
    .select("name, timezone")
    .eq("id", institutionId)
    .maybeSingle();
  timezone = (institution?.timezone as string | null) ?? null;

  if (integrationId) {
    const { data: integration } = await service
      .from("admission_integrations")
      .select("id, display_name, config, vendor_id")
      .eq("id", integrationId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (integration) {
      integrationName = String(integration.display_name ?? "Integration");
      settings = parseVendorAckSettings(
        (integration.config as Record<string, unknown> | null) ?? null,
      );
      vendorId = (integration.vendor_id as string | null) ?? null;
    }
  }

  const emails = new Set<string>();
  for (const email of settings?.toEmails ?? []) {
    const trimmed = email.trim().toLowerCase();
    if (trimmed.includes("@")) emails.add(trimmed);
  }

  if (vendorId) {
    const { data: vendor } = await service
      .from("admission_vendors")
      .select("name, contact_email")
      .eq("id", vendorId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (vendor?.name) vendorName = String(vendor.name);
    const contact = String(vendor?.contact_email ?? "")
      .trim()
      .toLowerCase();
    if (contact.includes("@")) emails.add(contact);
  }

  if (emails.size === 0) return null;
  return {
    toEmails: [...emails].slice(0, 10),
    vendorName,
    integrationName,
    timezone,
  };
}

async function sendSafeVendorAlert(input: {
  institutionId: string;
  integrationId?: string | null;
  subject: string;
  text: string;
  idempotencyKey: string;
  /** When vendor recipients are missing, notify internal ops recipients instead. */
  internalFallbackEmails?: string[];
}): Promise<{ sent: number; usedInternalFallback: boolean }> {
  const resolved = await resolveVendorAlertRecipients(input.institutionId, input.integrationId);
  const candidates =
    resolved && resolved.toEmails.length > 0
      ? resolved.toEmails
      : (input.internalFallbackEmails ?? []);
  const { allowed: recipients, skipped } = filterDeliverableOutboundRecipients(candidates);
  if (skipped.length > 0) {
    logger.warn("Vendor ops alert skipped non-deliverable recipients", {
      skippedCount: skipped.length,
    });
  }
  if (recipients.length === 0) return { sent: 0, usedInternalFallback: false };

  const provider = createEmailProvider();
  let sent = 0;
  for (const to of recipients) {
    const branded = prepareInstitutionEmail({
      bodyHtml: plainTextBodyToEmailHtml(input.text),
      previewText: input.subject,
    });
    const result = await provider.send({
      to,
      subject: input.subject,
      text: input.text,
      html: branded.html,
      idempotencyKey: `${input.idempotencyKey}:${to}`,
      attachments: branded.logoAttachment ? [branded.logoAttachment] : undefined,
    });
    if (result.ok) sent += 1;
  }
  return {
    sent,
    usedInternalFallback: !(resolved && resolved.toEmails.length > 0),
  };
}

export async function notifyVendorIntegrationDisabled(input: {
  institutionId: string;
  integrationId: string;
  internalFallbackEmails?: string[];
}): Promise<{ sent: number }> {
  const resolved = await resolveVendorAlertRecipients(input.institutionId, input.integrationId);
  const when = formatTemplateDateTime(new Date().toISOString(), resolved?.timezone ?? null);
  const subject = "Vendor integration disabled";
  const text = [
    `Hello ${resolved?.vendorName ?? "Partner"},`,
    "",
    `The integration "${resolved?.integrationName ?? "Integration"}" has been disabled.`,
    `Time: ${when}`,
    "",
    "Please contact the college Admissions / Integration team if this was unexpected.",
    "This message does not include credentials or secrets.",
    "",
    "Regards,",
    "Admissions Integrations",
  ].join("\n");
  const result = await sendSafeVendorAlert({
    institutionId: input.institutionId,
    integrationId: input.integrationId,
    subject,
    text,
    idempotencyKey: `vendor-ops:disabled:${input.integrationId}:${new Date().toISOString().slice(0, 13)}`,
    internalFallbackEmails: input.internalFallbackEmails,
  });
  return { sent: result.sent };
}

/** In-memory rate limit for auth/config failure alerts (per process). */
const authFailureBuckets = new Map<string, { count: number; windowStartedAt: number }>();
export const VENDOR_AUTH_FAILURE_WINDOW_MS = 15 * 60_000;
export const VENDOR_AUTH_FAILURE_THRESHOLD = 5;

export function resetVendorAuthFailureBucketsForTests() {
  authFailureBuckets.clear();
}

/** Pure rate-limit gate used by notifyVendorAuthFailureThreshold. */
export function recordVendorAuthFailureAndShouldAlert(
  key: string,
  now = Date.now(),
): { shouldAlert: boolean; count: number } {
  const bucket = authFailureBuckets.get(key) ?? { count: 0, windowStartedAt: now };
  if (now - bucket.windowStartedAt > VENDOR_AUTH_FAILURE_WINDOW_MS) {
    bucket.count = 0;
    bucket.windowStartedAt = now;
  }
  bucket.count += 1;
  if (bucket.count < VENDOR_AUTH_FAILURE_THRESHOLD) {
    authFailureBuckets.set(key, bucket);
    return { shouldAlert: false, count: bucket.count };
  }
  bucket.count = 0;
  bucket.windowStartedAt = now;
  authFailureBuckets.set(key, bucket);
  return { shouldAlert: true, count: VENDOR_AUTH_FAILURE_THRESHOLD };
}

export async function notifyVendorAuthFailureThreshold(input: {
  institutionId: string;
  integrationId: string;
  safeErrorCode?: string | null;
  internalFallbackEmails?: string[];
}): Promise<{ sent: number; suppressed: boolean }> {
  const key = `${input.institutionId}:${input.integrationId}`;
  const gate = recordVendorAuthFailureAndShouldAlert(key);
  if (!gate.shouldAlert) {
    return { sent: 0, suppressed: true };
  }

  const resolved = await resolveVendorAlertRecipients(input.institutionId, input.integrationId);
  const subject = "Vendor integration authentication / configuration alert";
  const text = [
    `Hello ${resolved?.vendorName ?? "Partner"},`,
    "",
    `Repeated authentication or configuration failures were detected for "${resolved?.integrationName ?? "Integration"}".`,
    input.safeErrorCode ? `Category: ${input.safeErrorCode}` : "",
    "",
    "Please verify your integration credentials with the college. No secrets are included in this message.",
    "",
    "Regards,",
    "Admissions Integrations",
  ]
    .filter(Boolean)
    .join("\n");

  const result = await sendSafeVendorAlert({
    institutionId: input.institutionId,
    integrationId: input.integrationId,
    subject,
    text,
    idempotencyKey: `vendor-ops:auth:${input.integrationId}:${new Date().toISOString().slice(0, 13)}`,
    internalFallbackEmails: input.internalFallbackEmails,
  });
  return { sent: result.sent, suppressed: false };
}

export async function notifyVendorProcessingFailure(input: {
  institutionId: string;
  integrationId?: string | null;
  receiptCode?: string | null;
  batchReference?: string | null;
  safeErrorCategory?: string | null;
  internalFallbackEmails?: string[];
}): Promise<{ sent: number }> {
  const resolved = await resolveVendorAlertRecipients(input.institutionId, input.integrationId);
  const subject = "Vendor lead processing failure";
  const text = [
    `Hello ${resolved?.vendorName ?? "Partner"},`,
    "",
    `A lead submission for "${resolved?.integrationName ?? "Integration"}" could not be processed.`,
    input.receiptCode ? `Receipt: ${input.receiptCode}` : "",
    input.batchReference ? `Batch: ${input.batchReference}` : "",
    input.safeErrorCategory ? `Category: ${input.safeErrorCategory}` : "",
    "",
    "Please contact Admissions support. This message does not include stack traces or secrets.",
    "",
    "Regards,",
    "Admissions Integrations",
  ]
    .filter(Boolean)
    .join("\n");

  const result = await sendSafeVendorAlert({
    institutionId: input.institutionId,
    integrationId: input.integrationId,
    subject,
    text,
    idempotencyKey: `vendor-ops:procfail:${input.receiptCode ?? input.batchReference ?? "x"}:${new Date().toISOString().slice(0, 13)}`,
    internalFallbackEmails: input.internalFallbackEmails,
  });
  return { sent: result.sent };
}

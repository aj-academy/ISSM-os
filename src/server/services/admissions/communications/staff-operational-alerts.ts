import "server-only";

import {
  DEFAULT_COMM_JOB_FAILURE_DAILY_ALERT_CAP,
  staffCommJobDailyAlertSlotKey,
  staffCommJobTerminalAlertKey,
  staffOpsAlertCivilDay,
  staffVendorAckBacklogAlertKey,
} from "@/lib/admissions/communications/staff-ops-alert-dedupe";
import { plainTextBodyToEmailHtml } from "@/lib/email/institution-email-layout";
import { filterDeliverableOutboundRecipients } from "@/lib/email/outbound-recipient-policy";
import { prepareInstitutionEmail } from "@/lib/email/prepare-institution-email";
import { createEmailProvider } from "@/server/services/email/create-email-provider";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { logger } from "@/lib/logger/logger";

/**
 * Staff operational alerts for Phase 1C.
 *
 * - Never includes passwords or secrets.
 * - Never recursively alerts when the staff alert itself fails.
 * - Prefer consolidated messages over one email per row.
 * - A claim succeeds only on a newly inserted ledger row; conflicts never overwrite a claim.
 */

const ALERT_MARKER = "staff-ops-alert";

function maskSupportCopy(lines: string[]) {
  return lines.filter(Boolean).join("\n");
}

function brandOpsEmail(text: string, previewText: string) {
  return prepareInstitutionEmail({
    bodyHtml: plainTextBodyToEmailHtml(text),
    previewText,
    includeAutomatedDisclaimer: true,
  });
}

async function resolveOpsRecipients(institutionId: string): Promise<string[]> {
  const service = createServiceRoleClient();
  const { data } = await service
    .from("admissions_staff_memberships")
    .select(
      "role_code, status, users!admissions_staff_memberships_user_id_fkey!inner ( email, status )",
    )
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("role_code", ["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER", "MODULE_ADMIN"])
    .limit(20);

  const emails: string[] = [];
  for (const row of data ?? []) {
    const users = row.users as
      | { email?: string; status?: string }
      | { email?: string; status?: string }[]
      | null;
    const user = Array.isArray(users) ? users[0] : users;
    if (!user || user.status !== "ACTIVE") continue;
    const email = String(user.email ?? "")
      .trim()
      .toLowerCase();
    if (email.includes("@")) emails.push(email);
  }
  const { allowed, skipped } = filterDeliverableOutboundRecipients(emails);
  if (skipped.length > 0) {
    logger.warn("Staff ops alert skipped non-deliverable synthetic recipients", {
      skippedCount: skipped.length,
      // Domains only — never log full mailboxes in aggregate beyond count.
      sampleDomains: [...new Set(skipped.map((e) => e.split("@")[1] ?? ""))].slice(0, 5),
    });
  }
  return allowed.slice(0, 10);
}

/**
 * Claim the single terminal failure slot for this specific job ID.
 * Prevents duplicate alerts if the same job is processed repeatedly or concurrently.
 */
async function claimCommunicationJobTerminalAlert(input: {
  institutionId: string;
  jobId: string;
  category?: string | null;
  attemptCount: number;
}): Promise<boolean> {
  const service = createServiceRoleClient();
  const alertKey = staffCommJobTerminalAlertKey(input.jobId);
  const summary = [
    `Job=${input.jobId}`,
    `Category=${input.category ?? "UNKNOWN"}`,
    `Attempts=${input.attemptCount}`,
  ]
    .join("; ")
    .slice(0, 500);

  const { data, error } = await service
    .from("admission_whatsapp_ops_alerts")
    .upsert(
      {
        institution_id: input.institutionId,
        alert_key: alertKey,
        severity: "WARNING",
        title: "Communication job failure alert claimed",
        summary,
        metric_value: input.attemptCount,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "institution_id,alert_key", ignoreDuplicates: true },
    )
    .select("id");

  if (!error && data?.length) return true;
  if (!error) {
    logger.info("Staff communication failure alert already claimed for job", {
      jobId: input.jobId,
    });
    return false;
  }
  logger.warn("Staff communication failure alert claim failed; skipping send to avoid SMTP spam", {
    jobId: input.jobId,
    code: error.code,
  });
  return false;
}

/**
 * Claim an institution-scoped daily alert slot for Asia/Kolkata civil day.
 * Caps the number of terminal failure emails staff receive per IST day to prevent flooding.
 */
async function claimCommunicationJobDailyAlertSlot(input: {
  institutionId: string;
  civilDay: string;
  jobId: string;
  dailyCap?: number;
}): Promise<{ allowed: boolean; slotIndex: number | null; isLastSlot: boolean }> {
  const service = createServiceRoleClient();
  const cap = input.dailyCap ?? DEFAULT_COMM_JOB_FAILURE_DAILY_ALERT_CAP;

  for (let slot = 1; slot <= cap; slot++) {
    const alertKey = staffCommJobDailyAlertSlotKey(input.civilDay, slot);
    const summary = [
      `CivilDay=${input.civilDay}`,
      `Slot=${slot}`,
      `Cap=${cap}`,
      `Job=${input.jobId}`,
    ]
      .join("; ")
      .slice(0, 500);

    const { data, error } = await service
      .from("admission_whatsapp_ops_alerts")
      .upsert(
        {
          institution_id: input.institutionId,
          alert_key: alertKey,
          severity: "WARNING",
          title: `Communication failure daily alert slot ${slot} claimed`,
          summary,
          metric_value: slot,
          last_seen_at: new Date().toISOString(),
        },
        { onConflict: "institution_id,alert_key", ignoreDuplicates: true },
      )
      .select("id");

    if (!error && data?.length) {
      return { allowed: true, slotIndex: slot, isLastSlot: slot === cap };
    }
    if (!error) continue;
    logger.warn("Communication failure daily alert slot claim failed; skipping to avoid SMTP spam", {
      code: error.code,
      slot,
    });
    return { allowed: false, slotIndex: null, isLastSlot: false };
  }

  logger.info("Staff communication failure alert daily cap reached; throttling email send", {
    institutionId: input.institutionId,
    civilDay: input.civilDay,
    cap,
  });
  return { allowed: false, slotIndex: null, isLastSlot: false };
}

/**
 * Terminal communication job failure (after retry exhaustion).
 * Callers must ensure this is not invoked for transient retries.
 * Atomically claims job-level and daily-slot deduplication keys before SMTP send.
 */
export async function notifyStaffCommunicationJobTerminalFailure(input: {
  institutionId: string;
  jobId: string;
  templateCode?: string | null;
  category?: string | null;
  attemptCount: number;
  dailyCap?: number;
}): Promise<{ sent: number }> {
  if (!input.jobId || !input.institutionId || input.attemptCount < 1) return { sent: 0 };

  const jobClaimed = await claimCommunicationJobTerminalAlert(input);
  if (!jobClaimed) return { sent: 0 };

  const civilDay = staffOpsAlertCivilDay();
  const dailySlot = await claimCommunicationJobDailyAlertSlot({
    institutionId: input.institutionId,
    civilDay,
    jobId: input.jobId,
    dailyCap: input.dailyCap,
  });
  if (!dailySlot.allowed) return { sent: 0 };

  const recipients = await resolveOpsRecipients(input.institutionId);
  if (recipients.length === 0) return { sent: 0 };

  const provider = createEmailProvider();
  const idempotencyKey = `${ALERT_MARKER}:comm-job-terminal:${input.jobId}`;
  const subject = "Admissions communication failed after retries";
  const lines = [
    "An Admissions outbound communication reached terminal failure.",
    "",
    `Job: ${input.jobId}`,
    input.templateCode ? `Template: ${input.templateCode}` : "",
    input.category ? `Category: ${input.category}` : "",
    `Attempts: ${input.attemptCount}`,
    "",
    "Open Admissions → Automation → Operations to review and retry if appropriate.",
    "This alert does not contain recipient PII or provider credentials.",
  ];

  if (dailySlot.isLastSlot) {
    lines.push(
      "",
      `Notice: Daily failure alert cap reached for ${civilDay}. Subsequent operational failure alerts for today are throttled to protect your inbox. All failures remain visible in Operations.`,
    );
  }

  const text = maskSupportCopy(lines);

  let sent = 0;
  for (const to of recipients) {
    try {
      const branded = brandOpsEmail(text, subject);
      const result = await provider.send({
        to,
        subject,
        text,
        html: branded.html,
        idempotencyKey: `${idempotencyKey}:${to}`,
        attachments: branded.logoAttachment ? [branded.logoAttachment] : undefined,
      });
      if (result.ok) sent += 1;
    } catch (error) {
      logger.warn("Staff communication-failure alert send failed", {
        code: error instanceof Error ? error.name : "UNKNOWN",
      });
    }
  }
  return { sent };
}

export async function notifyStaffHandoverNeedsAttention(input: {
  institutionId: string;
  handoverId: string;
  applicationId?: string | null;
  status: "FAILED" | "NEEDS_REVIEW" | "NEEDS_RETRY";
  failureCode?: string | null;
}): Promise<{ sent: number }> {
  if (input.status === "NEEDS_RETRY") return { sent: 0 };
  const recipients = await resolveOpsRecipients(input.institutionId);
  if (recipients.length === 0) return { sent: 0 };
  const provider = createEmailProvider();
  const idempotencyKey = `${ALERT_MARKER}:handover:${input.handoverId}:${input.status}`;
  const subject = `Student handover ${input.status.replaceAll("_", " ").toLowerCase()}`;
  const text = maskSupportCopy([
    "A student handover requires Admissions attention.",
    "",
    `Handover: ${input.handoverId}`,
    input.applicationId ? `Application: ${input.applicationId}` : "",
    `Status: ${input.status}`,
    input.failureCode ? `Code: ${input.failureCode}` : "",
    "",
    "Open the application handover workspace to resolve.",
  ]);
  let sent = 0;
  for (const to of recipients) {
    try {
      const branded = brandOpsEmail(text, subject);
      const result = await provider.send({
        to,
        subject,
        text,
        html: branded.html,
        idempotencyKey: `${idempotencyKey}:${to}`,
        attachments: branded.logoAttachment ? [branded.logoAttachment] : undefined,
      });
      if (result.ok) sent += 1;
    } catch {
      /* never recurse */
    }
  }
  return { sent };
}

/**
 * Consolidated vendor ack backlog / stuck PROCESSING scan (one email).
 */
export async function notifyStaffCriticalIntakeFailure(input: {
  institutionId: string;
  intakeEventId: string;
  receiptCode?: string | null;
  safeErrorCategory?: string | null;
}): Promise<{ sent: number }> {
  const recipients = await resolveOpsRecipients(input.institutionId);
  if (recipients.length === 0) {
    logger.warn("Staff intake-failure alert skipped: no ops recipients", {
      institutionId: input.institutionId,
    });
    return { sent: 0 };
  }
  const provider = createEmailProvider();
  const idempotencyKey = `${ALERT_MARKER}:intake-fail:${input.intakeEventId}`;
  const subject = "Critical vendor intake failure requires attention";
  const text = maskSupportCopy([
    "A vendor/integration intake receipt failed and needs intervention.",
    "",
    `Receipt event: ${input.intakeEventId}`,
    input.receiptCode ? `Receipt code: ${input.receiptCode}` : "",
    input.safeErrorCategory ? `Category: ${input.safeErrorCategory}` : "",
    "",
    "Open Admissions → Integrations to review the receipt.",
    "This alert does not include stack traces or secrets.",
  ]);
  let sent = 0;
  for (const to of recipients) {
    try {
      const branded = brandOpsEmail(text, subject);
      const result = await provider.send({
        to,
        subject,
        text,
        html: branded.html,
        idempotencyKey: `${idempotencyKey}:${to}`,
        attachments: branded.logoAttachment ? [branded.logoAttachment] : undefined,
      });
      if (result.ok) sent += 1;
    } catch {
      /* never recurse */
    }
  }
  return { sent };
}

/**
 * Claim one send slot for this institution + IST civil day.
 * SMTP does not honor Idempotency-Key, so the intake cron would otherwise
 * re-mail Admissions Manager/Admin on every pass while FAILED acks remain.
 * Reuses admission_whatsapp_ops_alerts unique (institution_id, alert_key) as a
 * durable ledger (STAFF_EMAIL:* keys are filtered out of WhatsApp ops UI).
 */
async function claimVendorAckBacklogAlertDay(input: {
  institutionId: string;
  failedCount: number;
  stuckProcessingCount: number;
  stuckReceiptCount: number;
  civilDay: string;
}): Promise<boolean> {
  const service = createServiceRoleClient();
  const alertKey = staffVendorAckBacklogAlertKey(input.institutionId, input.civilDay);
  const summary = [
    `Failed=${input.failedCount}`,
    `StuckProcessing=${input.stuckProcessingCount}`,
    `StuckReceipts=${input.stuckReceiptCount}`,
    `Day=${input.civilDay}`,
  ]
    .join("; ")
    .slice(0, 500);
  const { data, error } = await service
    .from("admission_whatsapp_ops_alerts")
    .upsert(
      {
        institution_id: input.institutionId,
        alert_key: alertKey,
        severity: "WARNING",
        title: "Vendor ack backlog email claimed",
        summary,
        metric_value: input.failedCount + input.stuckProcessingCount + input.stuckReceiptCount,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "institution_id,alert_key", ignoreDuplicates: true },
    )
    .select("id");
  if (!error && data?.length) return true;
  if (!error) {
    logger.info("Vendor ack backlog staff alert already claimed for civil day", {
      civilDay: input.civilDay,
    });
    return false;
  }
  logger.warn("Vendor ack backlog alert claim failed; skipping send to avoid SMTP spam", {
    code: error.code,
  });
  return false;
}

export async function notifyStaffVendorAckBacklog(input: {
  institutionId: string;
  failedCount: number;
  stuckProcessingCount: number;
  stuckReceiptCount: number;
}): Promise<{ sent: number }> {
  const total = input.failedCount + input.stuckProcessingCount + input.stuckReceiptCount;
  if (total <= 0) return { sent: 0 };
  const civilDay = staffOpsAlertCivilDay();
  const claimed = await claimVendorAckBacklogAlertDay({ ...input, civilDay });
  if (!claimed) return { sent: 0 };

  const recipients = await resolveOpsRecipients(input.institutionId);
  if (recipients.length === 0) return { sent: 0 };
  const provider = createEmailProvider();
  const idempotencyKey = `${ALERT_MARKER}:vendor-ack-backlog:${input.institutionId}:${civilDay}`;
  const subject = "Vendor acknowledgement backlog requires attention";
  const text = maskSupportCopy([
    "Vendor acknowledgement / receipt backlog summary:",
    "",
    `Failed acknowledgements: ${input.failedCount}`,
    `Stuck PROCESSING acknowledgements: ${input.stuckProcessingCount}`,
    `Stuck intake receipts: ${input.stuckReceiptCount}`,
    "",
    "Open Admissions → Integrations to review acknowledgements.",
  ]);
  let sent = 0;
  for (const to of recipients) {
    try {
      const branded = brandOpsEmail(text, subject);
      const result = await provider.send({
        to,
        subject,
        text,
        html: branded.html,
        idempotencyKey: `${idempotencyKey}:${to}`,
        attachments: branded.logoAttachment ? [branded.logoAttachment] : undefined,
      });
      if (result.ok) sent += 1;
    } catch {
      /* never recurse */
    }
  }
  return { sent };
}

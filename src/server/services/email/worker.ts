import "server-only";

import {
  externalSideEffectsAllowed,
  isNonDeliverableOutboundEmail,
} from "@/lib/email/outbound-recipient-policy";
import { dataClassColumnMissing } from "@/lib/identity/data-class";
import { liveDeliveryDecision } from "@/lib/identity/live-delivery";
import { resolveAppUrl } from "@/lib/env/app-url";
import { getEmailWorkerBatchSize, isOutboundEmailConfigured, isServiceRoleConfigured } from "@/lib/env/server";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { resolveInstitutionEmailName } from "@/lib/notifications/resolve-institution-email-name";
import { nextAttemptAt, sanitizeProviderError, shouldGiveUp } from "@/lib/notifications/retry";
import { emailActionForUserStatus } from "@/lib/notifications/user-status";
import {
  isTimetableEmailEvent,
  renderAcademicGenericEmail,
  renderTimetableEmail,
  templateKeyForEvent,
} from "@/lib/notifications/templates";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { createEmailProvider } from "@/server/services/email/create-email-provider";
import type { EmailProvider, ProviderResult } from "@/server/services/email/provider";
import type { NotificationEventKey } from "@/types/notifications";

export type ClaimedDelivery = {
  id: string;
  event_id: string;
  user_id: string;
  to_email: string;
  template_key: string;
  attempt_count: number;
  max_attempts: number;
  idempotency_key: string;
  institution_id?: string | null;
};

export type WorkerRunResult = {
  ok: boolean;
  processed: number;
  accepted: number;
  failed: number;
  skipped: number;
  message: string;
};

export function workerConfigError() {
  if (!isPublicSupabaseConfigured() || !isServiceRoleConfigured()) {
    return "Email worker cannot run because the database is not configured.";
  }
  if (!isOutboundEmailConfigured()) {
    return "Email worker cannot send because the selected email provider is not configured.";
  }
  return null;
}

export async function runEmailWorker(provider: EmailProvider = createEmailProvider()): Promise<WorkerRunResult> {
  const configError = workerConfigError();
  if (configError) {
    return { ok: false, processed: 0, accepted: 0, failed: 0, skipped: 0, message: configError };
  }

  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.rpc("claim_email_deliveries", {
    p_limit: getEmailWorkerBatchSize(),
  });
  if (error) {
    return { ok: false, processed: 0, accepted: 0, failed: 0, skipped: 0, message: "Email queue could not be claimed." };
  }

  const claimed = (data ?? []) as ClaimedDelivery[];
  let accepted = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of claimed) {
    const outcome = await processClaimedDelivery(row, { provider, supabase });
    if (outcome === "PROVIDER_ACCEPTED") accepted += 1;
    else if (outcome === "SKIPPED") skipped += 1;
    else failed += 1;
  }

  return {
    ok: true,
    processed: claimed.length,
    accepted,
    failed,
    skipped,
    message: claimed.length === 0 ? "No email jobs were due." : "Email worker finished.",
  };
}

export async function processClaimedDelivery(
  row: ClaimedDelivery,
  deps: {
    provider: EmailProvider;
    supabase: ReturnType<typeof createServiceRoleClient>;
  },
) {
  const { data: user } = await deps.supabase
    .from("users")
    .select("status")
    .eq("id", row.user_id)
    .maybeSingle();
  const classLookup = await deps.supabase
    .from("users")
    .select("data_class")
    .eq("id", row.user_id)
    .maybeSingle();
  const recipientClass = (classLookup.data as { data_class?: string | null } | null)?.data_class;
  const columnMissing = dataClassColumnMissing(classLookup.error);
  const recipientDecision = liveDeliveryDecision({
    creator: null,
    recipient:
      classLookup.error && !columnMissing
        ? { readable: true, dataClass: null }
        : { readable: !classLookup.error, dataClass: recipientClass ?? null },
  });
  if (!recipientDecision.deliver) {
    await deps.supabase
      .from("email_deliveries")
      .update({
        status: "SKIPPED",
        last_error_code: recipientDecision.code === "TEST_SCOPE" ? "TEST_SCOPE_BLOCKED" : "AMBIGUOUS_SCOPE",
        last_error_message:
          recipientDecision.code === "TEST_SCOPE"
            ? "TEST scope cannot send live email."
            : "Recipient scope is not verified.",
        failed_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("status", "PROCESSING");
    return "SKIPPED";
  }

  if (emailActionForUserStatus(user?.status) === "SKIPPED") {
    await deps.supabase
      .from("email_deliveries")
      .update({
        status: "SKIPPED",
        last_error_code: "INACTIVE_USER",
        last_error_message: "Recipient is not an active user.",
        failed_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("status", "PROCESSING");
    return "SKIPPED";
  }

  const { data: event } = await deps.supabase
    .from("notification_events")
    .select("event_key, title, body_text, metadata")
    .eq("id", row.event_id)
    .maybeSingle();

  const metadata = (event?.metadata ?? {}) as {
    institutionName?: string;
    subjectName?: string;
    sectionName?: string;
    date?: string | null;
    startTime?: string | null;
    endTime?: string | null;
    room?: string | null;
    data_class?: string | null;
  };

  let lookedUpInstitutionName: string | null = null;
  const institutionId = row.institution_id;
  if (institutionId) {
    const { data: institution } = await deps.supabase
      .from("institutions")
      .select("name")
      .eq("id", institutionId)
      .maybeSingle();
    lookedUpInstitutionName = institution?.name ?? null;
  } else {
    const { data: delivery } = await deps.supabase
      .from("email_deliveries")
      .select("institution_id")
      .eq("id", row.id)
      .maybeSingle();
    if (delivery?.institution_id) {
      const { data: institution } = await deps.supabase
        .from("institutions")
        .select("name")
        .eq("id", delivery.institution_id)
        .maybeSingle();
      lookedUpInstitutionName = institution?.name ?? null;
    }
  }

  const appUrl = resolveAppUrl();
  const eventKey = (event?.event_key ?? "TIMETABLE_UPDATED") as NotificationEventKey;
  const institutionName = resolveInstitutionEmailName({
    metadataInstitutionName: metadata.institutionName,
    lookedUpInstitutionName,
  });
  const rendered = isTimetableEmailEvent(eventKey)
    ? renderTimetableEmail(eventKey, {
        institutionName,
        subjectName: metadata.subjectName ?? "Class",
        sectionName: metadata.sectionName ?? "Section",
        date: metadata.date,
        startTime: metadata.startTime,
        endTime: metadata.endTime,
        room: metadata.room,
        ctaUrl: `${appUrl}/academics/student/timetable`,
      })
    : renderAcademicGenericEmail(eventKey, {
        institutionName,
        title: event?.title ?? "Academic update",
        bodyText: event?.body_text ?? "",
        ctaUrl: academicCtaForEvent(eventKey, appUrl),
      });

  if (!externalSideEffectsAllowed(metadata.data_class)) {
    await deps.supabase
      .from("email_deliveries")
      .update({
        status: "SKIPPED",
        last_error_code: "TEST_SCOPE_BLOCKED",
        last_error_message: "TEST scope cannot send live email.",
        failed_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("status", "PROCESSING");
    return "SKIPPED";
  }

  if (isNonDeliverableOutboundEmail(row.to_email)) {
    await deps.supabase
      .from("email_deliveries")
      .update({
        status: "SKIPPED",
        last_error_code: "NON_DELIVERABLE_RECIPIENT",
        last_error_message: "Recipient address uses a non-deliverable or synthetic domain.",
        failed_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .eq("status", "PROCESSING");
    return "SKIPPED";
  }

  const result: ProviderResult = await deps.provider.send({
    to: row.to_email,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    idempotencyKey: row.idempotency_key,
    attachments: rendered.attachments.length > 0 ? rendered.attachments : undefined,
  });

  if (result.ok) {
    await deps.supabase
      .from("email_deliveries")
      .update({
        status: "PROVIDER_ACCEPTED",
        provider_message_id: result.providerMessageId,
        sent_at: new Date().toISOString(),
        last_error_code: null,
        last_error_message: null,
      })
      .eq("id", row.id)
      .eq("status", "PROCESSING");
    return "PROVIDER_ACCEPTED";
  }

  const giveUp = shouldGiveUp(row.attempt_count, row.max_attempts, result.code);
  await deps.supabase
    .from("email_deliveries")
    .update({
      status: "FAILED",
      last_error_code: result.code,
      last_error_message: sanitizeProviderError(result.message),
      failed_at: new Date().toISOString(),
      next_attempt_at: giveUp || !result.retryable ? null : nextAttemptAt(row.attempt_count),
      attempt_count: giveUp ? row.max_attempts : row.attempt_count,
    })
    .eq("id", row.id)
    .eq("status", "PROCESSING");
  return "FAILED";
}

export function claimedTemplateKey(eventKey: NotificationEventKey) {
  return templateKeyForEvent(eventKey);
}

function academicCtaForEvent(eventKey: NotificationEventKey, appUrl: string) {
  const base = appUrl.replace(/\/$/, "");
  if (eventKey === "ASSESSMENT_CREATED" || eventKey === "ASSESSMENT_UPDATED") {
    return `${base}/academics/student/assessments`;
  }
  if (eventKey === "ANNOUNCEMENT_PUBLISHED") {
    return `${base}/student/announcements`;
  }
  return `${base}/student`;
}

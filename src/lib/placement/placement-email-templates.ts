import { emailActionButtonHtml } from "@/lib/email/institution-email-layout";
import { prepareInstitutionEmail } from "@/lib/email/prepare-institution-email";
import type { PlacementEmailEventKey } from "@/lib/placement/placement-email-feature";

export type PlacementEmailRenderInput = {
  eventKey: PlacementEmailEventKey;
  institutionName: string;
  recipientName: string;
  summaryLine: string;
  ctaUrl: string;
  ctaLabel?: string;
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function placementEmailSubject(eventKey: PlacementEmailEventKey, institutionName: string): string {
  switch (eventKey) {
    case "PLACEMENT_INTERVIEW_SCHEDULED":
      return `${institutionName}: Interview scheduled`;
    case "PLACEMENT_INTERVIEW_RESCHEDULED":
      return `${institutionName}: Interview rescheduled`;
    case "PLACEMENT_INTERVIEW_CANCELLED":
      return `${institutionName}: Interview cancelled`;
    case "PLACEMENT_OFFER_PUBLISHED":
      return `${institutionName}: Offer available`;
    case "PLACEMENT_JOINING_FINALIZED":
      return `${institutionName}: Joining status updated`;
  }
}

export function renderPlacementTransactionalEmail(input: PlacementEmailRenderInput) {
  const title = placementEmailSubject(input.eventKey, input.institutionName);
  const greeting = `Dear ${input.recipientName.trim() || "Student"},`;
  const body = input.summaryLine.trim();
  const ctaLabel = input.ctaLabel?.trim() || "Open Placements";
  const bodyHtml = [
    `<p style="margin:0 0 12px 0;">${escapeHtml(greeting)}</p>`,
    `<p style="margin:0 0 16px 0;">${escapeHtml(body)}</p>`,
    emailActionButtonHtml(ctaLabel, input.ctaUrl),
  ].join("");
  const prepared = prepareInstitutionEmail({
    bodyHtml,
    institutionName: input.institutionName,
    previewText: title,
  });
  return {
    subject: title,
    text: `${greeting}\n\n${body}\n\n${ctaLabel}: ${input.ctaUrl}`,
    html: prepared.html,
    attachments: prepared.logoAttachment ? [prepared.logoAttachment] : [],
    templateKey: `placement.${input.eventKey.toLowerCase()}.v1`,
  };
}

/** Pure plan used by hooks — never sends. */
export function buildPlacementEmailPlan(input: {
  eventKey: PlacementEmailEventKey;
  enabled: boolean;
  toEmail: string | null | undefined;
  recipientName: string;
  institutionName: string;
  summaryLine: string;
  ctaUrl: string;
  idempotencyKey: string;
}) {
  if (!input.enabled) {
    return { shouldSend: false as const, reason: "EVENT_DISABLED" as const };
  }
  const to = String(input.toEmail ?? "")
    .trim()
    .toLowerCase();
  if (!to.includes("@")) {
    return { shouldSend: false as const, reason: "NO_RECIPIENT" as const };
  }
  const rendered = renderPlacementTransactionalEmail({
    eventKey: input.eventKey,
    institutionName: input.institutionName,
    recipientName: input.recipientName,
    summaryLine: input.summaryLine,
    ctaUrl: input.ctaUrl,
  });
  return {
    shouldSend: true as const,
    to,
    idempotencyKey: input.idempotencyKey,
    rendered,
  };
}

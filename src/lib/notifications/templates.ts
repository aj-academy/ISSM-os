import { emailActionButtonHtml } from "@/lib/email/institution-email-layout";
import { prepareInstitutionEmail } from "@/lib/email/prepare-institution-email";
import { resolveAppUrl } from "@/lib/env/app-url";
import type { NotificationEventKey } from "@/types/notifications";

export type TimetableTemplateContext = {
  institutionName: string;
  subjectName: string;
  sectionName: string;
  date?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  room?: string | null;
  ctaUrl: string;
};

export const TIMETABLE_TEMPLATE_KEYS = {
  TIMETABLE_CREATED: "timetable.created.v1",
  TIMETABLE_UPDATED: "timetable.updated.v1",
  TIMETABLE_CANCELLED: "timetable.cancelled.v1",
  TIMETABLE_RESCHEDULED: "timetable.rescheduled.v1",
} as const;

export const ASSESSMENT_TEMPLATE_KEYS = {
  ASSESSMENT_CREATED: "assessment.created.v1",
  ASSESSMENT_UPDATED: "assessment.updated.v1",
} as const;

export function templateKeyForEvent(eventKey: NotificationEventKey) {
  if (eventKey in TIMETABLE_TEMPLATE_KEYS) {
    return TIMETABLE_TEMPLATE_KEYS[eventKey as keyof typeof TIMETABLE_TEMPLATE_KEYS];
  }
  if (eventKey in ASSESSMENT_TEMPLATE_KEYS) {
    return ASSESSMENT_TEMPLATE_KEYS[eventKey as keyof typeof ASSESSMENT_TEMPLATE_KEYS];
  }
  return "academic.generic.v1";
}

export function renderTimetableInApp(eventKey: NotificationEventKey, context: TimetableTemplateContext) {
  const when = formatWhen(context);
  if (eventKey === "TIMETABLE_CANCELLED") {
    return {
      title: "A class has been cancelled",
      body: `${context.subjectName}${when} is cancelled.${context.room ? ` Room ${context.room} will not meet.` : ""}`,
    };
  }
  if (eventKey === "TIMETABLE_RESCHEDULED") {
    return {
      title: "A class has been rescheduled",
      body: `${context.subjectName} now meets${when}${context.room ? ` in ${context.room}` : ""}.`,
    };
  }
  if (eventKey === "TIMETABLE_CREATED") {
    return {
      title: "A class has been added to your timetable",
      body: `${context.subjectName} · ${context.sectionName}${when}${context.room ? ` · ${context.room}` : ""}.`,
    };
  }
  return {
    title: "Your timetable has been updated",
    body: `${context.subjectName} · ${context.sectionName}${when} has changed.`,
  };
}

export function renderTimetableEmail(eventKey: NotificationEventKey, context: TimetableTemplateContext) {
  const inApp = renderTimetableInApp(eventKey, context);
  const safeBody = escapeHtml(inApp.body);
  const ctaUrl = absoluteCtaUrl(sanitizeCtaUrl(context.ctaUrl));
  const bodyHtml = [
    `<p style="margin:0 0 16px 0;">${safeBody}</p>`,
    emailActionButtonHtml("Open Timetable", ctaUrl),
  ].join("");
  const prepared = prepareInstitutionEmail({
    bodyHtml,
    institutionName: context.institutionName,
    previewText: inApp.title,
  });
  return {
    templateKey: templateKeyForEvent(eventKey),
    subject: `${context.institutionName}: ${inApp.title}`,
    text: `${inApp.body}\n\nOpen timetable: ${ctaUrl}`,
    html: prepared.html,
    attachments: prepared.logoAttachment ? [prepared.logoAttachment] : [],
  };
}

export type AcademicGenericEmailContext = {
  institutionName: string;
  title: string;
  bodyText: string;
  ctaUrl: string;
  ctaLabel?: string;
};

/** Shared renderer for assessment / announcement / generic Academics queue rows. */
export function renderAcademicGenericEmail(
  eventKey: NotificationEventKey,
  context: AcademicGenericEmailContext,
) {
  const title = String(context.title ?? "").trim() || "Academic update";
  const body = String(context.bodyText ?? "").trim() || "You have a new academic notification.";
  const ctaUrl = absoluteCtaUrl(sanitizeCtaUrl(context.ctaUrl));
  const ctaLabel = context.ctaLabel?.trim() || defaultCtaLabel(eventKey);
  const bodyHtml = [
    `<p style="margin:0 0 16px 0;">${escapeHtml(body)}</p>`,
    emailActionButtonHtml(ctaLabel, ctaUrl),
  ].join("");
  const prepared = prepareInstitutionEmail({
    bodyHtml,
    institutionName: context.institutionName,
    previewText: title,
  });
  return {
    templateKey: templateKeyForEvent(eventKey),
    subject: `${context.institutionName}: ${title}`,
    text: `${body}\n\n${ctaLabel}: ${ctaUrl}`,
    html: prepared.html,
    attachments: prepared.logoAttachment ? [prepared.logoAttachment] : [],
  };
}

export function isTimetableEmailEvent(eventKey: NotificationEventKey | string) {
  return eventKey in TIMETABLE_TEMPLATE_KEYS;
}

function defaultCtaLabel(eventKey: NotificationEventKey | string) {
  if (eventKey === "ASSESSMENT_CREATED" || eventKey === "ASSESSMENT_UPDATED") return "Open Assessments";
  if (eventKey === "ANNOUNCEMENT_PUBLISHED") return "Open Announcements";
  return "Open Academics";
}

export function templateContainsForbiddenContent(content: string) {
  return /marks|document request|whatsapp|password|service.role|api[_-]?key/i.test(content);
}

function formatWhen(context: TimetableTemplateContext) {
  const parts = [context.date, context.startTime && context.endTime ? `${context.startTime}–${context.endTime}` : null]
    .filter(Boolean)
    .join(" ");
  return parts ? ` on ${parts}` : "";
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function sanitizeCtaUrl(value: string) {
  if (value.startsWith("/") || value.startsWith("https://")) {
    return value;
  }
  return "/";
}

function absoluteCtaUrl(value: string) {
  if (value.startsWith("https://")) return value;
  if (value.startsWith("/")) return `${resolveAppUrl().replace(/\/$/, "")}${value}`;
  return resolveAppUrl();
}

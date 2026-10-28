import { ISSM_BRAND_COLORS as C, ISSM_INSTITUTION_DISPLAY_NAME } from "@/lib/email/institution-branding";
import type { InstitutionEmailLogoAttachment } from "@/lib/email/institution-email-assets";
import { emailActionButtonHtml } from "@/lib/email/institution-email-layout";
import { prepareInstitutionEmail } from "@/lib/email/prepare-institution-email";

function escapeHtml(value: string) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeEmailHref(value: string) {
  const trimmed = String(value ?? "").trim();
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/")) return trimmed;
  return "#";
}

export type UserWelcomeEmailInput = {
  recipientName: string;
  roleLabel: string;
  institutionName?: string | null;
  loginUrl: string;
  moduleLabel: string;
  supportEmail?: string | null;
  activationInviteSent: boolean;
};

export function renderUserWelcomeEmail(input: UserWelcomeEmailInput) {
  const name = escapeHtml(input.recipientName.trim() || "Colleague");
  const role = escapeHtml(input.roleLabel);
  const moduleLabel = escapeHtml(input.moduleLabel);
  const institution =
    (input.institutionName || ISSM_INSTITUTION_DISPLAY_NAME).trim() || ISSM_INSTITUTION_DISPLAY_NAME;
  const loginUrl = input.loginUrl;

  const activationCopy = input.activationInviteSent
    ? `<p style="margin:0 0 16px 0;">A separate secure invitation email has been sent so you can set your password and activate your account. That message contains your activation link — we never send passwords by email.</p>`
    : `<p style="margin:0 0 16px 0;">Your account already exists. Sign in with your existing credentials using the button below.</p>`;

  const bodyHtml = [
    `<p style="margin:0 0 16px 0;">Dear ${name},</p>`,
    `<p style="margin:0 0 16px 0;">Welcome to <strong>${escapeHtml(institution)}</strong>. You have been granted access to <strong>${moduleLabel}</strong> as <strong>${role}</strong>.</p>`,
    activationCopy,
    `<p style="margin:0 0 8px 0;">After activation, use the official application login:</p>`,
    emailActionButtonHtml("Open application login", loginUrl),
    `<p style="margin:0;font-size:13px;color:${C.muted};">If the button does not work, copy and paste this URL into your browser:<br /><a href="${escapeHtml(sanitizeEmailHref(loginUrl))}" style="color:${C.navy};word-break:break-all;">${escapeHtml(loginUrl)}</a></p>`,
  ].join("");

  const text = [
    `Dear ${input.recipientName.trim() || "Colleague"},`,
    "",
    `Welcome to ${institution}. You have been granted access to ${input.moduleLabel} as ${input.roleLabel}.`,
    "",
    input.activationInviteSent
      ? "A separate secure invitation email has been sent so you can set your password. Passwords are never sent by email."
      : "Your account already exists. Sign in with your existing credentials.",
    "",
    `Login: ${loginUrl}`,
    "",
    `Kind regards,`,
    institution,
  ].join("\n");

  const prepared = prepareInstitutionEmail({
    bodyHtml,
    institutionName: institution,
    supportEmail: input.supportEmail,
    previewText: `Welcome to ${institution} — ${input.moduleLabel} access`,
  });
  return {
    subject: `${institution}: Welcome to ${input.moduleLabel}`,
    text,
    html: prepared.html,
    attachments: prepared.logoAttachment
      ? [prepared.logoAttachment]
      : ([] as InstitutionEmailLogoAttachment[]),
  };
}

export type StudentWelcomeEmailInput = {
  studentName: string;
  institutionName?: string | null;
  programmeName?: string | null;
  batchName?: string | null;
  semesterName?: string | null;
  sectionName?: string | null;
  registrationNumber?: string | null;
  portalUrl?: string | null;
  authAccountReady: boolean;
  supportEmail?: string | null;
};

export function renderStudentWelcomeEmail(input: StudentWelcomeEmailInput) {
  const name = escapeHtml(input.studentName.trim() || "Student");
  const institution =
    (input.institutionName || ISSM_INSTITUTION_DISPLAY_NAME).trim() || ISSM_INSTITUTION_DISPLAY_NAME;

  const detailRows: Array<[string, string]> = [];
  if (input.programmeName?.trim()) detailRows.push(["Programme", input.programmeName.trim()]);
  if (input.batchName?.trim()) detailRows.push(["Batch", input.batchName.trim()]);
  if (input.semesterName?.trim()) detailRows.push(["Semester", input.semesterName.trim()]);
  if (input.sectionName?.trim()) detailRows.push(["Section", input.sectionName.trim()]);
  if (input.registrationNumber?.trim()) {
    detailRows.push(["Registration number", input.registrationNumber.trim()]);
  }

  const detailsHtml =
    detailRows.length === 0
      ? ""
      : `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px 0;width:100%;">
${detailRows
  .map(
    ([label, value]) =>
      `<tr><td style="padding:4px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:${C.muted};width:140px;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:4px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:${C.text};"><strong>${escapeHtml(value)}</strong></td></tr>`,
  )
  .join("")}
</table>`;

  const authCopy = input.authAccountReady
    ? `<p style="margin:0 0 16px 0;">Your student portal login is ready. Check your inbox for a separate secure activation email to set your password. Passwords are never sent by email.</p>`
    : `<p style="margin:0 0 16px 0;">Your student academic profile has been recorded. Portal login instructions will follow separately once your account is activated — this message does not grant login access by itself.</p>`;

  const portalBlock =
    input.portalUrl && input.authAccountReady
      ? emailActionButtonHtml("Open student portal", input.portalUrl)
      : "";

  const bodyHtml = [
    `<p style="margin:0 0 16px 0;">Dear ${name},</p>`,
    `<p style="margin:0 0 16px 0;">Welcome to <strong>${escapeHtml(institution)}</strong>. This message confirms your student onboarding details.</p>`,
    detailsHtml,
    authCopy,
    portalBlock,
  ].join("");

  const textLines = [
    `Dear ${input.studentName.trim() || "Student"},`,
    "",
    `Welcome to ${institution}. This message confirms your student onboarding details.`,
    "",
    ...detailRows.map(([label, value]) => `${label}: ${value}`),
    "",
    input.authAccountReady
      ? "Your student portal login is ready. Check your inbox for a separate secure activation email. Passwords are never sent by email."
      : "Your academic profile has been recorded. Portal login instructions will follow separately once your account is activated.",
  ];
  if (input.portalUrl && input.authAccountReady) {
    textLines.push("", `Student portal: ${input.portalUrl}`);
  }
  textLines.push("", "Kind regards,", institution);

  const prepared = prepareInstitutionEmail({
    bodyHtml,
    institutionName: institution,
    supportEmail: input.supportEmail,
    previewText: `Student onboarding — ${institution}`,
  });
  return {
    subject: `${institution}: Student onboarding`,
    text: textLines.join("\n"),
    html: prepared.html,
    attachments: prepared.logoAttachment
      ? [prepared.logoAttachment]
      : ([] as InstitutionEmailLogoAttachment[]),
  };
}

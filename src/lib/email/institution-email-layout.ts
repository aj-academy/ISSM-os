import {
  INSTITUTION_EMAIL_MARKER,
  ISSM_BRAND_COLORS as C,
  ISSM_EMAIL_LOGO_DISPLAY_WIDTH,
  ISSM_INSTITUTION_DISPLAY_NAME,
  ISSM_LOGO_INTRINSIC,
} from "@/lib/email/institution-branding";
import {
  resolveConfiguredSupportEmail,
  resolveInstitutionEmailLogoUrl,
} from "@/lib/email/institution-branding-url";

export type InstitutionEmailLayoutInput = {
  /** Inner HTML fragment (paragraphs, lists, buttons). Trusted markup from our renderers. */
  bodyHtml: string;
  /** Optional preheader / preview text. */
  previewText?: string;
  /** Institution label for footer; defaults to ISSM Business School. */
  institutionName?: string | null;
  /** Override support email; falls back to configured env only. */
  supportEmail?: string | null;
  /** When false, omit the automated-email disclaimer. */
  includeAutomatedDisclaimer?: boolean;
  /**
   * Logo `src`. Defaults to absolute HTTPS URL.
   * Pass `cid:issm-institution-logo` when attaching the PNG inline.
   */
  logoSrc?: string;
};

function escapeHtml(value: string) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function emailActionButtonHtml(label: string, href: string): string {
  const safeHref = sanitizeEmailHref(href);
  const safeLabel = escapeHtml(label);
  return [
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">`,
    `<tr><td align="center" bgcolor="${C.red}" style="border-radius:6px;background-color:${C.red};">`,
    `<a href="${escapeHtml(safeHref)}" style="display:inline-block;padding:12px 22px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:6px;">${safeLabel}</a>`,
    `</td></tr></table>`,
  ].join("");
}

function sanitizeEmailHref(value: string) {
  const trimmed = String(value ?? "").trim();
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/")) {
    return trimmed;
  }
  return "#";
}

export function isAlreadyInstitutionBranded(html: string) {
  // Only our marker means chrome is already applied. A staff-authored <html>
  // document is NOT treated as branded — see inject path below.
  return html.includes(INSTITUTION_EMAIL_MARKER);
}

function buildLogoBlock(logoUrl: string, institution: string, logoHeight: number) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
  <tr>
    <td align="center" style="padding:28px 24px 20px 24px;background-color:${C.background};">
      <img src="${escapeHtml(logoUrl)}" width="${ISSM_EMAIL_LOGO_DISPLAY_WIDTH}" height="${logoHeight}" alt="${institution} logo" style="display:block;width:${ISSM_EMAIL_LOGO_DISPLAY_WIDTH}px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;" />
    </td>
  </tr>
  <tr>
    <td style="padding:0 24px 16px 24px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="border-top:1px solid ${C.border};font-size:0;line-height:0;">&nbsp;</td></tr>
      </table>
    </td>
  </tr>
</table>`;
}

/**
 * Wraps a content fragment in the shared ISSM institutional email chrome.
 * Table-based + inline CSS for Gmail / Outlook / mobile clients.
 */
export function wrapInstitutionEmailHtml(input: InstitutionEmailLayoutInput): string {
  if (isAlreadyInstitutionBranded(input.bodyHtml)) {
    return input.bodyHtml;
  }

  const logoUrl = input.logoSrc?.trim() || resolveInstitutionEmailLogoUrl();
  const logoHeight = Math.round(
    (ISSM_EMAIL_LOGO_DISPLAY_WIDTH * ISSM_LOGO_INTRINSIC.height) / ISSM_LOGO_INTRINSIC.width,
  );
  const institution = escapeHtml(
    (input.institutionName || ISSM_INSTITUTION_DISPLAY_NAME).trim() || ISSM_INSTITUTION_DISPLAY_NAME,
  );
  const support = input.supportEmail?.trim() || resolveConfiguredSupportEmail() || null;
  const preview = escapeHtml(input.previewText ?? "");
  const includeDisclaimer = input.includeAutomatedDisclaimer !== false;

  const supportRow = support
    ? `<p style="margin:0 0 8px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:${C.muted};">Support: <a href="mailto:${escapeHtml(support)}" style="color:${C.navy};text-decoration:underline;">${escapeHtml(support)}</a></p>`
    : "";

  const disclaimerRow = includeDisclaimer
    ? `<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:16px;color:${C.muted};">This is an automated message from ${institution}. Please do not reply unless a reply address was provided.</p>`
    : "";

  const logoBlock = buildLogoBlock(logoUrl, institution, logoHeight);

  // Staff-authored full HTML documents: inject institutional header after <body>
  // so custom markup still receives the logo without nesting a second document.
  if (/<html[\s>]/i.test(input.bodyHtml)) {
    const injected = input.bodyHtml.replace(
      /(<body[^>]*>)/i,
      `$1${INSTITUTION_EMAIL_MARKER}${logoBlock}`,
    );
    if (injected !== input.bodyHtml) {
      return injected.includes(INSTITUTION_EMAIL_MARKER)
        ? injected
        : `${INSTITUTION_EMAIL_MARKER}${injected}`;
    }
    return `${INSTITUTION_EMAIL_MARKER}${logoBlock}${input.bodyHtml}`;
  }

  return `${INSTITUTION_EMAIL_MARKER}
<!DOCTYPE html>
<html lang="en">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${institution}</title>
</head>
<body style="margin:0;padding:0;background-color:${C.footerBg};">
${preview ? `<div style="display:none;font-size:1px;color:${C.footerBg};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${preview}</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${C.footerBg};padding:24px 12px;">
  <tr>
    <td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:${C.background};border:1px solid ${C.border};">
        <tr>
          <td>
            ${logoBlock}
          </td>
        </tr>
        <tr>
          <td style="padding:24px 28px 8px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:24px;color:${C.text};">
            ${input.bodyHtml}
          </td>
        </tr>
        <tr>
          <td style="padding:8px 28px 28px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:24px;color:${C.text};">
            <p style="margin:0;">Kind regards,<br /><strong>${institution}</strong></p>
          </td>
        </tr>
        <tr>
          <td style="padding:18px 28px;background-color:${C.footerBg};border-top:1px solid ${C.border};">
            <p style="margin:0 0 8px 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:18px;color:${C.navy};font-weight:700;">${institution}</p>
            ${supportRow}
            ${disclaimerRow}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/** Convert plain text body into simple HTML paragraphs for branding wrap. */
export function plainTextBodyToEmailHtml(text: string): string {
  const escaped = escapeHtml(text).replace(/\r?\n/g, "<br />");
  return `<p style="margin:0;">${escaped}</p>`;
}

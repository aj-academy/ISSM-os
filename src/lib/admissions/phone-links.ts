/**
 * Outbound communication link helpers for Admissions CRM.
 * Never mutates stored CRM mobile values — normalize for links/validation only.
 */

export type OutboundPhoneLink = {
  /** Digits only (no +) for https://wa.me/{digits} */
  waMeDigits: string;
  /** RFC3966-style tel target, e.g. +919876543210 */
  telHref: string;
  /** E.164 with leading + */
  e164: string;
};

const INDIAN_MOBILE_10 = /^[6-9]\d{9}$/;

function stripToDigits(raw: string): string {
  return raw.replace(/\D/g, "");
}

function isIndianMobile10(digits: string): boolean {
  return INDIAN_MOBILE_10.test(digits);
}

/**
 * Normalize a stored mobile for WhatsApp (wa.me) and tel: links.
 * Returns null when the value is empty, ambiguous, or invalid — callers must
 * not open a chat/call in that case.
 */
export function normalizePhoneForOutboundLink(
  raw: string | null | undefined,
): OutboundPhoneLink | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  if (/[A-Za-z]/.test(trimmed)) return null;

  const hasPlus = trimmed.startsWith("+");
  let digits = stripToDigits(trimmed);
  if (!digits) return null;

  // International dialing prefix 00…
  if (digits.startsWith("00")) digits = digits.slice(2);

  // Trunk-zero Indian national: 0 + 10-digit mobile
  if (digits.length === 11 && digits.startsWith("0") && isIndianMobile10(digits.slice(1))) {
    digits = `91${digits.slice(1)}`;
  }

  // Bare Indian 10-digit mobile → default country +91
  if (digits.length === 10 && isIndianMobile10(digits)) {
    digits = `91${digits}`;
  }

  // Already 91 + Indian mobile
  if (digits.length === 12 && digits.startsWith("91") && isIndianMobile10(digits.slice(2))) {
    return toLink(digits);
  }

  // Explicit + international (or already normalized India above)
  if (hasPlus) {
    if (digits.length < 8 || digits.length > 15) return null;
    if (digits.startsWith("0")) return null;
    return toLink(digits);
  }

  // Without +: only accept unambiguous India forms already handled above.
  // Other national numbers without a country code are rejected to avoid
  // opening the wrong contact.
  if (digits.length === 12 && digits.startsWith("91") && isIndianMobile10(digits.slice(2))) {
    return toLink(digits);
  }

  return null;
}

function toLink(digits: string): OutboundPhoneLink {
  const e164 = `+${digits}`;
  return {
    waMeDigits: digits,
    telHref: `tel:${e164}`,
    e164,
  };
}

/** External WhatsApp chat URL. Does not send via Cloud API. */
export function admissionsWhatsAppChatUrl(raw: string | null | undefined): string | null {
  const normalized = normalizePhoneForOutboundLink(raw);
  if (!normalized) return null;
  return `https://wa.me/${normalized.waMeDigits}`;
}

/** tel: URI for device/OS dialer. Does not place a call by itself. */
export function admissionsTelHref(raw: string | null | undefined): string | null {
  return normalizePhoneForOutboundLink(raw)?.telHref ?? null;
}

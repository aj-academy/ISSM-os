/** Pure contact URL helpers for Lead Desk (no server imports). */

/**
 * Normalize a staff-visible mobile for WhatsApp click-to-chat.
 * - Strips non-digits for the wa.me path
 * - Defaults bare Indian 10-digit numbers to country code 91
 * - Does not duplicate an existing country code
 * - Leaves other international digit lengths unchanged (staff can edit in composer)
 */
export function normalizeWhatsAppDigits(mobile: string): string | null {
  const trimmed = mobile.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith("91") && /^91[6-9]\d{9}$/.test(digits)) {
    return digits;
  }
  if (digits.length === 11 && digits.startsWith("0") && /^0[6-9]\d{9}$/.test(digits)) {
    return `91${digits.slice(1)}`;
  }
  // Trunk + country: 091XXXXXXXXXX
  if (digits.length === 13 && digits.startsWith("091") && /^091[6-9]\d{9}$/.test(digits)) {
    return digits.slice(1);
  }
  return digits;
}

/**
 * Official WhatsApp click-to-chat link.
 * Optional `text` is encoded as `?text=` — files cannot be attached via wa.me.
 */
export function whatsappHref(mobile: string, text?: string | null) {
  const digits = normalizeWhatsAppDigits(mobile);
  if (!digits || digits.length < 8) return null;
  const base = `https://wa.me/${digits}`;
  const message = (text ?? "").trim();
  if (!message) return base;
  return `${base}?text=${encodeURIComponent(message)}`;
}

/** Native dialer href from an authorized visible mobile value. */
export function telHref(mobile: string) {
  const trimmed = mobile.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/[^\d+]/g, "");
  if (!normalized || normalized === "+") return null;
  return `tel:${normalized}`;
}

/** Display helper for the WhatsApp composer recipient field. */
export function formatWhatsAppRecipientDisplay(mobile: string): string {
  const digits = normalizeWhatsAppDigits(mobile);
  if (!digits) return mobile.trim() || "No authorized mobile";
  return `+${digits}`;
}

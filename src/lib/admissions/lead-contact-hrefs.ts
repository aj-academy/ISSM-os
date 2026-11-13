/** Pure contact URL helpers for Lead Desk (no server imports). */

/**
 * Official WhatsApp click-to-chat link.
 * Optional `text` is encoded as `?text=` — files cannot be attached via wa.me.
 */
export function whatsappHref(mobile: string, text?: string | null) {
  const digits = mobile.replace(/\D/g, "");
  if (!digits) return null;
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

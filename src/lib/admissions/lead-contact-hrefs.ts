/** Pure contact URL helpers for Lead Desk (no server imports). */

export function whatsappHref(mobile: string) {
  const digits = mobile.replace(/\D/g, "");
  if (!digits) return null;
  return `https://wa.me/${digits}`;
}

/** Native dialer href from an authorized visible mobile value. */
export function telHref(mobile: string) {
  const trimmed = mobile.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/[^\d+]/g, "");
  if (!normalized || normalized === "+") return null;
  return `tel:${normalized}`;
}

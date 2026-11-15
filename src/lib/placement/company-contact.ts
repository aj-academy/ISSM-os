/**
 * Outbound contact links for placement coordination.
 * Stored values are not rewritten. Unsafe schemes never become a navigation target.
 * Links open the user's local mail/phone/WhatsApp client — they do not send messages.
 */

export function telUrl(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return null;
  let digits = trimmed.replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  const normalized = digits.startsWith("+")
    ? `+${digits.slice(1).replace(/\D/g, "")}`
    : digits.replace(/\D/g, "");
  if (normalized.startsWith("+")) {
    if (!/^\+\d{8,15}$/.test(normalized)) return null;
    return `tel:${normalized}`;
  }
  if (normalized.length === 11 && normalized.startsWith("0")) {
    return `tel:+91${normalized.slice(1)}`;
  }
  if (normalized.length === 10) return `tel:+91${normalized}`;
  if (!/^\d{8,15}$/.test(normalized)) return null;
  return `tel:${normalized}`;
}

export function whatsAppChatUrl(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return null;
  let digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  // India is the default national number, matching intake mobile rules.
  // Numbers that already include another country code are left intact.
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  if (!/^\d{8,15}$/.test(digits)) return null;
  return `https://wa.me/${digits}`;
}

export function mailtoUrl(raw: string | null | undefined): string | null {
  const email = raw?.trim() ?? "";
  if (!email || /[\s<>]/.test(email)) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return `mailto:${email}`;
}

export function companyContactActions(input: {
  email?: string | null;
  mobile?: string | null;
  website?: string | null;
}) {
  const emailHref = mailtoUrl(input.email);
  const phoneHref = telUrl(input.mobile);
  const whatsAppHref = whatsAppChatUrl(input.mobile);
  const websiteHref = safeWebsiteUrl(input.website);
  return {
    email: emailHref ? { href: emailHref, label: `Email ${input.email?.trim() ?? ""}` } : null,
    phone: phoneHref
      ? { href: phoneHref, label: `Call ${input.mobile?.trim() ?? ""}` }
      : null,
    whatsApp: whatsAppHref
      ? { href: whatsAppHref, label: `WhatsApp ${input.mobile?.trim() ?? ""}` }
      : null,
    website: websiteHref ? { href: websiteHref, label: "Visit website" } : null,
  };
}

/** Student contact actions — same safe link helpers; no auto-send. */
export function studentContactActions(input: {
  email?: string | null;
  mobile?: string | null;
}) {
  return companyContactActions({
    email: input.email,
    mobile: input.mobile,
  });
}

export function safeWebsiteUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim() ?? "";
  if (!value || /\s/.test(value)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(value);
  const candidate = hasScheme ? value : `https://${value}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (!parsed.hostname.includes(".")) return null;
  return parsed.toString();
}

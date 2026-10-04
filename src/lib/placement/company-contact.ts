/**
 * Outbound company contact links. Stored values are not rewritten.
 * Unsafe schemes never become a navigation target.
 */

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
  const whatsAppHref = whatsAppChatUrl(input.mobile);
  const websiteHref = safeWebsiteUrl(input.website);
  return {
    email: emailHref ? { href: emailHref, label: `Email ${input.email?.trim() ?? ""}` } : null,
    whatsApp: whatsAppHref
      ? { href: whatsAppHref, label: `WhatsApp ${input.mobile?.trim() ?? ""}` }
      : null,
    website: websiteHref ? { href: websiteHref, label: "Visit website" } : null,
  };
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

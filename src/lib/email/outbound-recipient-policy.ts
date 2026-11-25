/**
 * Outbound recipient safety for transactional / operational email.
 *
 * Blocks reserved and synthetic domains that SMTP will reject (e.g. RFC 2606
 * special-use TLDs and local fixture domains like issm.test). Does not rewrite
 * recipients to real staff and does not disable alerts.
 */

const NON_DELIVERABLE_TLDS = new Set([
  "test",
  "invalid",
  "localhost",
  "example",
  "local",
]);

const NON_DELIVERABLE_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "example.edu",
  "issm.test",
  "pending-email.issm.invalid",
]);

/**
 * A stored class other than REAL cannot send.
 * Null means the event metadata has no class; the caller must already have
 * verified the recipient or parent. An explicit unknown value does not send.
 */
export function externalSideEffectsAllowed(dataClass: string | null | undefined): boolean {
  const value = String(dataClass ?? "").trim().toUpperCase();
  if (!value) return true;
  return value === "REAL";
}

export function normalizeOutboundEmail(value: string): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

/**
 * True when the address is structurally invalid or uses a known non-routable /
 * synthetic domain. Real institutional mailboxes are left unchanged.
 */
export function isNonDeliverableOutboundEmail(value: string): boolean {
  const email = normalizeOutboundEmail(value);
  if (!email || email.length > 254) return true;
  if (!email.includes("@") || /[\s<>"',;]/.test(email)) return true;
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return true;
  const domain = email.slice(at + 1);
  if (!domain.includes(".")) return true;
  if (NON_DELIVERABLE_DOMAINS.has(domain)) return true;
  const tld = domain.split(".").pop() ?? "";
  if (NON_DELIVERABLE_TLDS.has(tld)) return true;
  if (domain.endsWith(".issm.test") || domain.endsWith(".issm.invalid")) return true;
  return false;
}

export function isDeliverableOutboundEmail(value: string): boolean {
  return !isNonDeliverableOutboundEmail(value);
}

export function filterDeliverableOutboundRecipients(emails: string[]): {
  allowed: string[];
  skipped: string[];
} {
  const allowed: string[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const raw of emails) {
    const email = normalizeOutboundEmail(raw);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    if (isNonDeliverableOutboundEmail(email)) {
      skipped.push(email);
      continue;
    }
    allowed.push(email);
  }
  return { allowed, skipped };
}

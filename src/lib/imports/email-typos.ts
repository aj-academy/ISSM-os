/**
 * Flags email domains that look mistyped so an administrator can review them.
 * Suggestions are display-only. An address is never changed automatically.
 */
const COMMON_DOMAIN_TYPOS: Record<string, string> = {
  "gamil.com": "gmail.com",
  "gmial.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.om": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "outlok.com": "outlook.com",
  "outloook.com": "outlook.com",
};

export type EmailTypoWarning = { domain: string; suggestedDomain: string; message: string };

export function detectEmailTypo(email: string | null | undefined): EmailTypoWarning | null {
  const domain = String(email ?? "").trim().toLowerCase().split("@")[1] ?? "";
  if (!domain) return null;
  // ".con" is not a real top-level domain.
  const suggestedDomain =
    COMMON_DOMAIN_TYPOS[domain] ?? (domain.endsWith(".con") ? `${domain.slice(0, -1)}m` : null);
  if (!suggestedDomain) return null;
  return {
    domain,
    suggestedDomain,
    message: `Possible email typo: ${domain}. Did the sheet mean ${suggestedDomain}?`,
  };
}

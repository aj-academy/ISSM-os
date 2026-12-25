/**
 * Canonical Admissions Communications Center routes.
 * Old Email Center / WhatsApp / Automation URLs redirect here.
 */

export const COMMUNICATIONS_ROOT_HREF = "/admissions/communications";
export const EMAIL_CAMPAIGNS_HREF = "/admissions/communications/email-campaigns";
export const EMAIL_AUTOMATION_HREF = "/admissions/communications/email-automation";
export const WHATSAPP_CAMPAIGNS_HREF = "/admissions/communications/whatsapp-campaigns";
export const WHATSAPP_AUTOMATION_HREF = "/admissions/communications/whatsapp-automation";

export const EMAIL_CAMPAIGN_TABS = [
  "overview",
  "compose",
  "recipients",
  "history",
  "reports",
  "templates",
  "settings",
] as const;
export type EmailCampaignTab = (typeof EMAIL_CAMPAIGN_TABS)[number];

export const EMAIL_AUTOMATION_TABS = ["overview", "rules", "templates", "history"] as const;
export type EmailAutomationTab = (typeof EMAIL_AUTOMATION_TABS)[number];

export const WHATSAPP_CAMPAIGN_TABS = ["inbox", "compose", "recipients", "templates", "history", "settings"] as const;
export type WhatsAppCampaignTab = (typeof WHATSAPP_CAMPAIGN_TABS)[number];

export const WHATSAPP_AUTOMATION_TABS = ["journeys", "rules", "ops", "templates"] as const;
export type WhatsAppAutomationTab = (typeof WHATSAPP_AUTOMATION_TABS)[number];

export type CommunicationsSearchParams = Record<string, string | string[] | undefined>;

export function firstSearchParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export function parseCommunicationsTab<T extends string>(
  raw: string | string[] | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  const value = String(firstSearchParam(raw) ?? "").trim();
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function communicationsHref(
  base: string,
  params?: URLSearchParams | Record<string, string | number | null | undefined>,
): string {
  const search =
    params instanceof URLSearchParams
      ? params
      : new URLSearchParams(
          Object.entries(params ?? {}).flatMap(([key, value]) =>
            value === null || value === undefined || value === ""
              ? []
              : [[key, String(value)]],
          ),
        );
  const qs = search.toString();
  return qs ? `${base}?${qs}` : base;
}

export function searchParamsToQuery(searchParams: CommunicationsSearchParams): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item) params.append(key, item);
      }
    } else if (value) {
      params.set(key, value);
    }
  }
  return params;
}

export function buildCommunicationsRedirect(
  destination: string,
  searchParams: CommunicationsSearchParams,
  extras?: Record<string, string>,
): string {
  const params = searchParamsToQuery(searchParams);
  if (extras) {
    for (const [key, value] of Object.entries(extras)) {
      params.set(key, value);
    }
  }
  return communicationsHref(destination, params);
}

/**
 * eSSL MB20 / eSSL Cloud provider contract.
 *
 * Portal URL https://esslcloud.com/ISSM/Default.aspx is a human UI, not an API.
 * Official API base URL, auth scheme, and schemas are UNKNOWN until vendor docs arrive.
 * This adapter stays disabled and must never invent endpoints or credentials.
 */

export type EsslProviderStatus =
  | "NOT_CONFIGURED"
  | "DISABLED"
  | "BLOCKED_BY_VENDOR"
  | "READY";

export type EsslProviderConfig = {
  status: EsslProviderStatus;
  vendorName: "eSSL";
  deviceModel: "MB20";
  portalUrl: string;
  apiBaseUrl: string | null;
  hasCredentials: boolean;
  message: string;
};

export type EsslSyncResult = {
  ok: false;
  status: EsslProviderStatus;
  reason: string;
};

export function getEsslProviderConfig(
  env: Record<string, string | undefined> = process.env,
): EsslProviderConfig {
  const apiBaseUrl = (env.ESSL_API_BASE_URL ?? "").trim() || null;
  const hasCredentials = Boolean(
    (env.ESSL_API_KEY ?? "").trim() || (env.ESSL_API_USERNAME ?? "").trim(),
  );
  // Refuse any accidental Production secret leakage into client bundles — this file is server-only imported.
  if (!apiBaseUrl || !hasCredentials) {
    return {
      status: "NOT_CONFIGURED",
      vendorName: "eSSL",
      deviceModel: "MB20",
      portalUrl: "https://esslcloud.com/ISSM/Default.aspx",
      apiBaseUrl: null,
      hasCredentials: false,
      message: "eSSL Cloud API not connected — CSV import available.",
    };
  }
  return {
    status: "DISABLED",
    vendorName: "eSSL",
    deviceModel: "MB20",
    portalUrl: "https://esslcloud.com/ISSM/Default.aspx",
    apiBaseUrl,
    hasCredentials: true,
    message:
      "eSSL Cloud API not connected — CSV import available. Adapter remains DISABLED until vendor schema verification.",
  };
}

export async function pullEsslAttendanceEvents(): Promise<EsslSyncResult> {
  const config = getEsslProviderConfig();
  return {
    ok: false,
    status: config.status,
    reason:
      config.status === "NOT_CONFIGURED"
        ? "BLOCKED BY VENDOR / NOT CONNECTED — no verified API contract"
        : "DISABLED — adapter will not call vendor endpoints until explicitly enabled after schema review",
  };
}

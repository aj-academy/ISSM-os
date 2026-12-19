"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  createPortalConnection,
  ensureDefaultIntegrations,
  generateWebsiteApiKey,
  getIntegration,
  loadIntegrationSecrets,
  replaceFieldMappings,
  testIntegrationConnection,
  updateIntegrationConfig,
  upsertIntegrationSecrets,
  upsertProgrammeMapping,
} from "@/server/services/admissions/integrations";
import {
  probeGoogleSheetsIntegration,
  syncGoogleSheetsIntegration,
} from "@/server/services/admissions/providers/google-sheets";
import { processShikshaMockFixture } from "@/server/services/admissions/providers/shiksha";
import { retryVendorAcknowledgement } from "@/server/services/admissions/vendor-acknowledgements";
import {
  ADMISSION_INTAKE_RESULT_LABELS,
  ADMISSION_PORTAL_PROVIDERS,
  type AdmissionIntegrationStatus,
  type AdmissionPortalProvider,
} from "@/types/admissions";

export type AdmissionsIntegrationActionResult =
  | { ok: true; message: string; apiKeyOnce?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const BASE = "/admissions/integrations";

function revalidateIntegrationPaths(integrationId?: string) {
  revalidatePath(BASE, "layout");
  revalidatePath(BASE);
  revalidatePath(`${BASE}/history`);
  if (integrationId) revalidatePath(`${BASE}/${integrationId}`);
  revalidatePath("/admissions/leads");
  revalidatePath("/admissions/dashboard");
}

export async function ensureIntegrationsAction(): Promise<AdmissionsIntegrationActionResult> {
  try {
    await ensureDefaultIntegrations();
    revalidateIntegrationPaths();
    return { ok: true, message: "Integration catalog ensured." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function updateIntegrationConfigAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "");
  try {
    const enabledRaw = formData.get("enabled");
    const statusRaw = String(formData.get("status") ?? "");
    const displayName = String(formData.get("displayName") ?? "").trim();
    const configJson = String(formData.get("configJson") ?? "").trim();
    let config: Record<string, unknown> | undefined;
    if (configJson) {
      config = JSON.parse(configJson) as Record<string, unknown>;
    }

    await updateIntegrationConfig({
      integrationId,
      displayName: displayName || undefined,
      enabled: enabledRaw === null || enabledRaw === undefined ? undefined : enabledRaw === "true",
      status: statusRaw
        ? (statusRaw as AdmissionIntegrationStatus)
        : undefined,
      config,
    });
    revalidateIntegrationPaths(integrationId);
    return { ok: true, message: "Integration updated." };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("updateIntegrationConfigAction failed");
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveIntegrationSecretsAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "");
  try {
    const secrets: Record<string, string> = {};
    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("secret_")) continue;
      if (typeof value !== "string") continue;
      secrets[key.slice("secret_".length)] = value;
    }
    await upsertIntegrationSecrets({ integrationId, secrets });
    revalidateIntegrationPaths(integrationId);
    return { ok: true, message: "Secrets saved. Values are not shown again." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function generateWebsiteApiKeyAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "");
  try {
    const apiKey = generateWebsiteApiKey();
    await upsertIntegrationSecrets({
      integrationId,
      secrets: { api_key: apiKey },
    });
    await updateIntegrationConfig({
      integrationId,
      enabled: true,
      status: "CONNECTED",
    });
    revalidateIntegrationPaths(integrationId);
    return {
      ok: true,
      message: "API key generated. Copy it now — it will not be shown again.",
      apiKeyOnce: apiKey,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

/**
 * Generates a Collegedunia partner API key without enabling the integration.
 * Keep disabled until QA tests and partner contract confirmation complete.
 */
export async function generateCollegeduniaApiKeyAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "");
  try {
    const integration = await getIntegration(integrationId);
    if (integration.provider !== "COLLEGEDUNIA") {
      return { ok: false, message: "This action is only for Collegedunia connections." };
    }
    const apiKey = generateWebsiteApiKey();
    await upsertIntegrationSecrets({
      integrationId,
      secrets: { api_key: apiKey },
    });
    // Intentionally leave enabled=false / not CONNECTED.
    revalidateIntegrationPaths(integrationId);
    return {
      ok: true,
      message:
        "API key generated. Copy it now — it will not be shown again. Connection stays disabled until you enable it after QA.",
      apiKeyOnce: apiKey,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

/**
 * Generates a dedicated Shiksha partner API key without enabling the integration.
 * Never reuses Collegedunia / Website / NoPaperForms secrets.
 * Keep disabled until QA tests and partner contract confirmation complete.
 */
export async function generateShikshaApiKeyAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "");
  try {
    const integration = await getIntegration(integrationId);
    if (integration.provider !== "SHIKSHA") {
      return { ok: false, message: "This action is only for Shiksha connections." };
    }
    const apiKey = generateWebsiteApiKey();
    await upsertIntegrationSecrets({
      integrationId,
      secrets: { api_key: apiKey },
    });
    // Intentionally leave enabled=false / not CONNECTED.
    revalidateIntegrationPaths(integrationId);
    return {
      ok: true,
      message:
        "API key generated. Copy it now — it will not be shown again. Connection stays disabled until you enable it after QA.",
      apiKeyOnce: apiKey,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveFieldMappingsAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "");
  try {
    const raw = String(formData.get("mappingsJson") ?? "[]");
    const mappings = JSON.parse(raw) as Array<{ external_field: string; issm_field: string }>;
    await replaceFieldMappings({ integrationId, mappings });
    revalidateIntegrationPaths(integrationId);
    return { ok: true, message: "Field mappings saved." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveProgrammeMappingAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "");
  try {
    await upsertProgrammeMapping({
      integrationId,
      externalValue: String(formData.get("externalValue") ?? ""),
      programmeId: String(formData.get("programmeId") ?? "") || null,
      admissionProgramOfferingId: String(formData.get("offeringId") ?? "") || null,
      defaultSource: String(formData.get("defaultSource") ?? "") || null,
    });
    revalidateIntegrationPaths(integrationId);
    return { ok: true, message: "Programme mapping saved." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createPortalConnectionAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const providerRaw = String(formData.get("provider") ?? "").trim();
  const displayName = String(formData.get("displayName") ?? "").trim();
  try {
    if (
      !(ADMISSION_PORTAL_PROVIDERS as readonly string[]).includes(providerRaw)
    ) {
      return { ok: false, message: "Unsupported portal provider." };
    }
    const row = await createPortalConnection({
      provider: providerRaw as AdmissionPortalProvider,
      displayName,
    });
    revalidateIntegrationPaths(row.id);
    return { ok: true, message: "Portal connection created." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function retryVendorAcknowledgementAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const acknowledgementId = String(formData.get("acknowledgementId") ?? "").trim();
  try {
    const { requireAdmissionsLeadOpsManager } = await import("@/server/authz/admissions");
    const ctx = await requireAdmissionsLeadOpsManager();
    const result = await retryVendorAcknowledgement({
      institutionId: ctx.session.user.institution_id,
      acknowledgementId,
    });
    revalidateIntegrationPaths();
    if (!result.queued) {
      if (result.reason === "NOT_FOUND") {
        return { ok: false, message: "Acknowledgement was not found." };
      }
      if (result.reason === "NOT_RETRYABLE") {
        return { ok: false, message: "Only failed acknowledgements can be retried." };
      }
      return {
        ok: false,
        message: `Acknowledgement retry was not queued (${result.reason ?? "unknown"}).`,
      };
    }
    return { ok: true, message: "Acknowledgement re-queued for delivery." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function processShikshaTestLeadAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "").trim();
  const payloadRaw = String(formData.get("payloadJson") ?? "").trim();
  try {
    const { requireAdmissionsLeadOpsManager } = await import("@/server/authz/admissions");
    const ctx = await requireAdmissionsLeadOpsManager();
    const institutionId = ctx.session.user.institution_id;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(payloadRaw || "{}") as Record<string, unknown>;
    } catch {
      return { ok: false, message: "Test lead payload must be valid JSON." };
    }
    if (!integrationId) {
      return { ok: false, message: "Connection is required." };
    }
    const secrets = await loadIntegrationSecrets(institutionId, integrationId);
    const apiKey =
      secrets.api_key ?? secrets.webhook_key ?? secrets.API_KEY ?? null;
    const result = await processShikshaMockFixture({
      institutionId,
      integrationId,
      apiKey,
      payload,
    });
    revalidateIntegrationPaths(integrationId);
    const receipt = result.body.receipt_id ? ` Receipt ${result.body.receipt_id}.` : "";
    const status = result.body.status ? ` Status: ${result.body.status}.` : "";
    return {
      ok: result.ok,
      message: `${result.body.message}${status}${receipt}`.trim(),
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function testIntegrationAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "");
  try {
    const current = await getIntegration(integrationId);
    if (current.provider === "GOOGLE_SHEETS") {
      const probed = await probeGoogleSheetsIntegration(integrationId);
      revalidateIntegrationPaths(integrationId);
      return { ok: probed.ok, message: probed.message };
    }
    const result = await testIntegrationConnection(integrationId);
    revalidateIntegrationPaths(integrationId);
    return { ok: result.ok, message: result.message };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function syncGoogleSheetsAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "");
  try {
    const summary = await syncGoogleSheetsIntegration(integrationId);
    revalidateIntegrationPaths(integrationId);
    return {
      ok: summary.failed === 0 || summary.created > 0 || summary.duplicates > 0,
      message: `${summary.message} Read ${summary.rowsRead}: created ${summary.created}, existing matches ${summary.duplicates}, invalid ${summary.invalid}, failed ${summary.failed}.`,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function retryIntakeEventAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const eventId = String(formData.get("eventId") ?? "");
  try {
    const { requireAdmissionsLeadOpsManager } = await import("@/server/authz/admissions");
    const { retryAdmissionLeadIntakeEvent } = await import(
      "@/server/services/admissions/lead-intake"
    );
    const ctx = await requireAdmissionsLeadOpsManager();
    const result = await retryAdmissionLeadIntakeEvent({
      institutionId: ctx.session.user.institution_id,
      eventId,
    });
    revalidateIntegrationPaths();
    if (result.reason === "RETRY_NOT_ALLOWED" || result.reason === "RETRY_CATEGORY_NOT_ALLOWED") {
      return { ok: false, message: "This intake event cannot be retried." };
    }
    if (result.reason === "RETRY_EVENT_NOT_FOUND") {
      return { ok: false, message: "Intake event was not found." };
    }
    if (result.reason === "RETRY_IN_FLIGHT" || result.reason === "IN_FLIGHT") {
      return { ok: false, message: "This intake event is being processed right now. Try again shortly." };
    }
    if (result.reason === "RETRY_PAYLOAD_UNAVAILABLE") {
      return {
        ok: false,
        message: "Retry payload is unavailable for this event. Re-sync from the provider instead.",
      };
    }
    return {
      ok: true,
      message: `Retry finished: ${ADMISSION_INTAKE_RESULT_LABELS[result.result] ?? result.result}${result.reason ? ` (${result.reason})` : ""}.`,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

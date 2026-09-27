"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ensureDefaultIntegrations,
  generateWebsiteApiKey,
  replaceFieldMappings,
  testIntegrationConnection,
  updateIntegrationConfig,
  upsertIntegrationSecrets,
  upsertProgrammeMapping,
} from "@/server/services/admissions/integrations";
import { syncGoogleSheetsIntegration } from "@/server/services/admissions/providers/google-sheets";
import {
  ADMISSION_INTAKE_RESULT_LABELS,
  type AdmissionIntegrationStatus,
} from "@/types/admissions";

export type AdmissionsIntegrationActionResult =
  | { ok: true; message: string; apiKeyOnce?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const BASE = "/admissions/integrations";

function revalidateIntegrationPaths(integrationId?: string) {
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

export async function testIntegrationAction(
  formData: FormData,
): Promise<AdmissionsIntegrationActionResult> {
  const integrationId = String(formData.get("integrationId") ?? "");
  try {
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
      message: `${summary.message} Read ${summary.rowsRead}: created ${summary.created}, duplicates ${summary.duplicates}, invalid ${summary.invalid}, failed ${summary.failed}.`,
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

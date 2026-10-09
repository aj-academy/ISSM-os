/**
 * Shiksha lead-portal adapter.
 *
 * LIVE CONNECTION STATUS: BLOCKED PENDING OFFICIAL API DETAILS.
 * No Shiksha webhook/API contract exists in this repository.
 * This module provides normalized intake + mock fixture processing only.
 */

import "server-only";

import {
  DEFAULT_SHIKSHA_MAPPINGS,
  normalizeShikshaFixturePayload,
  type ShikshaNormalizedLead,
} from "@/lib/admissions/shiksha-normalize";
import { buildVendorMachineAcknowledgement } from "@/lib/admissions/vendor-acknowledgement";
import {
  loadFieldMappingsForIntake,
  loadIntegrationForWebhook,
  loadIntegrationSecrets,
  loadProgrammeMappingsForIntake,
  safeTimingEqual,
} from "@/server/services/admissions/integrations";
import { processAdmissionLeadIntake } from "@/server/services/admissions/lead-intake";
import type { AdmissionLeadIntakeResult } from "@/types/admissions";

export const SHIKSHA_PROVIDER = "SHIKSHA" as const;
export const SHIKSHA_DEFAULT_SOURCE = "SHIKSHA";
export const SHIKSHA_LIVE_CONNECTION_STATUS = "BLOCKED_PENDING_OFFICIAL_API" as const;

export type ShikshaAdapterMode = "MOCK_FIXTURE" | "LIVE_BLOCKED";

export type ShikshaProcessResult = {
  ok: boolean;
  status: number;
  mode: ShikshaAdapterMode;
  body: {
    success: boolean;
    receipt_id?: string;
    status?: string;
    message: string;
    result?: AdmissionLeadIntakeResult["result"];
    reason?: string | null;
  };
  intake?: AdmissionLeadIntakeResult;
};

export async function processShikshaNormalizedLead(input: {
  institutionId: string;
  integrationId: string;
  lead: ShikshaNormalizedLead;
  mode?: ShikshaAdapterMode;
  batchId?: string | null;
}): Promise<ShikshaProcessResult> {
  const mode = input.mode ?? "MOCK_FIXTURE";
  const idempotencyKey = `shiksha:${input.integrationId}:${input.lead.externalLeadId}`;

  const result = await processAdmissionLeadIntake({
    institutionId: input.institutionId,
    provider: "SHIKSHA",
    integrationId: input.integrationId,
    idempotencyKey,
    externalLeadId: input.lead.externalLeadId,
    formOrCampaign: input.lead.campaign,
    batchId: input.batchId ?? null,
    source: SHIKSHA_DEFAULT_SOURCE,
    firstName: input.lead.firstName,
    lastName: input.lead.lastName,
    middleName: input.lead.middleName,
    mobile: input.lead.mobile,
    email: input.lead.email,
    programmeCode: input.lead.programmeCode,
    offeringCode: input.lead.offeringCode,
    enquirySummary: input.lead.enquirySummary,
    receivedAt: input.lead.receivedAt ?? new Date().toISOString(),
    metadata: {
      city: input.lead.city ?? null,
      adapter_mode: mode,
    },
    receiptRef: {
      external_lead_id: input.lead.externalLeadId,
      campaign: input.lead.campaign ?? null,
      provider: SHIKSHA_PROVIDER,
    },
  });

  const ack = buildVendorMachineAcknowledgement({
    receiptCode: result.receiptCode,
    intakeEventId: result.intakeEventId,
    result: result.result,
    receivedAt: input.lead.receivedAt,
  });

  const ok =
    result.result === "CREATED" ||
    result.result === "DUPLICATE" ||
    result.result === "AMBIGUOUS_DUPLICATE" ||
    result.result === "RECEIVED" ||
    result.result === "PROCESSING";

  return {
    ok,
    status: result.result === "CREATED" ? 201 : result.result === "INVALID" ? 400 : 200,
    mode,
    body: {
      success: ack.success,
      receipt_id: ack.receipt_id,
      status: ack.status,
      message: ack.message,
      result: result.result,
      reason: result.result === "INVALID" ? result.reason : null,
    },
    intake: result,
  };
}

export async function processShikshaWebhook(_input: {
  institutionId: string;
  integrationId?: string | null;
  headers: Record<string, string | null>;
  payload: Record<string, unknown>;
}): Promise<ShikshaProcessResult> {
  return {
    ok: false,
    status: 501,
    mode: "LIVE_BLOCKED",
    body: {
      success: false,
      message:
        "Shiksha live connection is blocked pending official API/webhook specification. Use the mock fixture processor for tests.",
      reason: SHIKSHA_LIVE_CONNECTION_STATUS,
    },
  };
}

export async function processShikshaMockFixture(input: {
  institutionId: string;
  integrationId: string;
  apiKey: string | null;
  payload: Record<string, unknown>;
  batchId?: string | null;
}): Promise<ShikshaProcessResult> {
  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: "SHIKSHA",
    integrationId: input.integrationId,
  });
  if (!integration) {
    return {
      ok: false,
      status: 404,
      mode: "MOCK_FIXTURE",
      body: { success: false, message: "Shiksha connection not found.", reason: "NOT_FOUND" },
    };
  }
  if (!integration.enabled) {
    return {
      ok: false,
      status: 403,
      mode: "MOCK_FIXTURE",
      body: {
        success: false,
        message: "Shiksha connection is not enabled.",
        reason: "DISABLED",
      },
    };
  }

  const secrets = await loadIntegrationSecrets(input.institutionId, integration.id);
  const expected = secrets.api_key ?? secrets.webhook_key ?? secrets.API_KEY ?? "";
  if (expected) {
    if (!input.apiKey || !safeTimingEqual(input.apiKey, expected)) {
      try {
        const { notifyVendorAuthFailureThreshold } = await import(
          "@/server/services/admissions/vendor-operational-alerts"
        );
        await notifyVendorAuthFailureThreshold({
          institutionId: input.institutionId,
          integrationId: integration.id,
        });
      } catch {
        /* best-effort */
      }
      return {
        ok: false,
        status: 401,
        mode: "MOCK_FIXTURE",
        body: { success: false, message: "Unauthorized.", reason: "UNAUTHORIZED" },
      };
    }
  }

  const configured = await loadFieldMappingsForIntake(input.institutionId, integration.id);
  const mappings = configured.length > 0 ? configured : DEFAULT_SHIKSHA_MAPPINGS;
  const { normalized, error } = normalizeShikshaFixturePayload(input.payload, mappings);
  if (!normalized) {
    return {
      ok: false,
      status: 400,
      mode: "MOCK_FIXTURE",
      body: {
        success: false,
        message: "Submission could not be processed because required information is invalid.",
        reason: error ?? "INVALID",
        status: "REJECTED_INVALID",
      },
    };
  }

  let programmeCode = normalized.programmeCode;
  if (programmeCode) {
    const programmeMaps = await loadProgrammeMappingsForIntake(
      input.institutionId,
      integration.id,
    );
    const hit = programmeMaps.find(
      (row) =>
        String(row.external_value ?? "")
          .trim()
          .toLowerCase() === programmeCode!.trim().toLowerCase(),
    );
    if (hit?.programme_code) {
      programmeCode = String(hit.programme_code);
    }
  }

  return processShikshaNormalizedLead({
    institutionId: input.institutionId,
    integrationId: integration.id,
    batchId: input.batchId ?? null,
    mode: "MOCK_FIXTURE",
    lead: {
      ...normalized,
      programmeCode,
    },
  });
}

export {
  DEFAULT_SHIKSHA_MAPPINGS,
  normalizeShikshaFixturePayload,
  type ShikshaNormalizedLead,
};

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  COLLEGE_INTEGRATION_HUB_PROVIDERS,
  getIntegrationHubProvider,
  INTEGRATION_HUB_PROVIDERS,
  mapIntakeResultToPublicStatus,
  publicAcknowledgementMessage,
} from "@/lib/admissions/integration-hub-catalog";
import { providerKeyToSlug, slugToProviderKey } from "@/lib/admissions/integration-hub-slug";
import { deriveHubCardStatus, hubCardCta } from "@/lib/admissions/integration-hub-status";
import {
  buildVendorMachineAcknowledgement,
  parseVendorAckSettings,
  shouldQueueIndividualVendorEmail,
  shouldSendBatchSummaryEmail,
} from "@/lib/admissions/vendor-acknowledgement";
import type { AdmissionIntegrationPublic } from "@/server/services/admissions/integrations";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261007120000_admissions_integration_hub_vendor_receipts.sql",
);
const hubUi = read("src/components/admissions/integration-hub-workspace.tsx");
const detailUi = read("src/components/admissions/integration-detail-workspace.tsx");
const guideUi = read("src/components/admissions/integration-provider-guide.tsx");
const panelUi = read("src/components/admissions/integration-connection-panel.tsx");
const leadIntake = read("src/server/services/admissions/lead-intake.ts");
const engine = read("src/server/services/admissions/intake/engine.ts");
const websiteApi = read("src/server/services/admissions/providers/website-api.ts");
const vendorAckService = read("src/server/services/admissions/vendor-acknowledgements.ts");
const integrationsAction = read("src/server/actions/admissions-integrations.ts");

function fakeConnection(
  overrides: Partial<AdmissionIntegrationPublic> = {},
): AdmissionIntegrationPublic {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    institution_id: "22222222-2222-4222-8222-222222222222",
    provider: "WEBSITE_API",
    display_name: "Website",
    status: "CONNECTED",
    enabled: true,
    config: {},
    secrets_configured: true,
    last_success_at: null,
    last_failure_at: null,
    last_error_category: null,
    last_error_summary: null,
    received_count: 0,
    created_count: 0,
    duplicate_count: 0,
    invalid_count: 0,
    failed_count: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    secrets_status: "Configured",
    ...overrides,
  };
}

describe("integration hub catalog", () => {
  it("registers implemented providers and lead portals without inventing connected state", () => {
    expect(INTEGRATION_HUB_PROVIDERS.some((p) => p.key === "META_LEAD_ADS" && p.implemented)).toBe(
      true,
    );
    expect(INTEGRATION_HUB_PROVIDERS.some((p) => p.key === "SHIKSHA")).toBe(true);
    expect(INTEGRATION_HUB_PROVIDERS.some((p) => p.key === "OTHER_LEAD_SOURCE")).toBe(true);
    expect(COLLEGE_INTEGRATION_HUB_PROVIDERS.map((p) => p.key)).toEqual([
      "META_LEAD_ADS",
      "GOOGLE_ADS_LEAD_FORMS",
      "GOOGLE_SHEETS",
      "WEBSITE_API",
      "SHIKSHA",
      "COLLEGEDUNIA",
    ]);
    expect(getIntegrationHubProvider("CAREERS360")?.collegeVisible).toBe(false);
    expect(getIntegrationHubProvider("WHATSAPP_BUSINESS")?.collegeVisible).toBe(false);
    expect(getIntegrationHubProvider("COLLEGEDUNIA")?.implemented).toBe(true);
    expect(getIntegrationHubProvider("COLLEGEDUNIA")?.liveAvailable).toBe(true);
    expect(getIntegrationHubProvider("COLLEGEDUNIA")?.providerContractRequired).toBe(false);
    expect(getIntegrationHubProvider("COLLEGEDEKHO")?.comingSoon).toBe(true);
    expect(providerKeyToSlug("GOOGLE_SHEETS")).toBe("google-sheets");
    expect(slugToProviderKey("website-api")).toBe("WEBSITE_API");
  });

  it("maps intake results to privacy-safe public vendor statuses", () => {
    expect(mapIntakeResultToPublicStatus("CREATED")).toBe("NEW_LEAD_CREATED");
    expect(mapIntakeResultToPublicStatus("DUPLICATE")).toBe("MATCHED_EXISTING");
    expect(mapIntakeResultToPublicStatus("AMBIGUOUS_DUPLICATE")).toBe("NEEDS_REVIEW");
    expect(mapIntakeResultToPublicStatus("INVALID")).toBe("REJECTED_INVALID");
    expect(publicAcknowledgementMessage("MATCHED_EXISTING")).toMatch(/matched an existing/i);
  });
});

describe("integration hub status derivation", () => {
  it("marks coming-soon catalog entries regardless of rows", () => {
    const def = getIntegrationHubProvider("GETMYUNI");
    expect(def).toBeTruthy();
    const summary = deriveHubCardStatus(def!, [fakeConnection({ provider: "GETMYUNI" as never })]);
    expect(summary.status).toBe("COMING_SOON");
    expect(hubCardCta(summary.status).action).toBe("none");
  });

  it("surfaces connected and needs-attention from real integration rows", () => {
    const def = getIntegrationHubProvider("WEBSITE_API")!;
    const connected = deriveHubCardStatus(def, [fakeConnection()]);
    expect(connected.status).toBe("CONNECTED");
    expect(connected.label).toBe("Connected");

    // Case A: Connected with no leads today remains Healthy (not Error).
    const healthyIdle = deriveHubCardStatus(def, [
      fakeConnection({ received_count: 0, last_success_at: null }),
    ]);
    expect(healthyIdle.status).toBe("CONNECTED");

    const attention = deriveHubCardStatus(def, [
      fakeConnection({
        status: "DISCONNECTED",
        enabled: true,
        secrets_configured: false,
      }),
    ]);
    expect(attention.status).toBe("NEEDS_ATTENTION");

    const disabled = deriveHubCardStatus(def, [
      fakeConnection({ status: "DISABLED", enabled: false }),
    ]);
    expect(disabled.status).toBe("DISABLED");

    const error = deriveHubCardStatus(def, [fakeConnection({ status: "ERROR" })]);
    expect(error.status).toBe("ERROR");
  });

  it("shows Shiksha as Connected only when its active integration is receiving leads", () => {
    const def = getIntegrationHubProvider("SHIKSHA")!;
    expect(def.liveAvailable).toBe(true);
    expect(def.providerContractRequired).toBe(false);
    const connected = deriveHubCardStatus(def, [
      fakeConnection({
        provider: "SHIKSHA",
        status: "CONNECTED",
        enabled: true,
        secrets_configured: true,
        received_count: 4,
      }),
    ]);
    expect(connected.status).toBe("CONNECTED");
    expect(connected.label).toBe("Connected");
    const notConnected = deriveHubCardStatus(def, [
      fakeConnection({
        provider: "SHIKSHA",
        status: "DISABLED",
        enabled: false,
      }),
    ]);
    expect(notConnected.status).toBe("DISABLED");
  });

  it("derives Collegedunia health from actual enabled Production status", () => {
    const def = getIntegrationHubProvider("COLLEGEDUNIA")!;
    expect(def.liveAvailable).toBe(true);
    expect(deriveHubCardStatus(def, []).status).toBe("NOT_CONNECTED");

    const connected = deriveHubCardStatus(def, [
      fakeConnection({
        provider: "COLLEGEDUNIA",
        status: "CONNECTED",
        enabled: true,
        secrets_configured: true,
        received_count: 302,
        created_count: 299,
        last_success_at: "2026-12-04T05:49:19.806Z",
      }),
    ]);
    expect(connected.status).toBe("CONNECTED");
    expect(connected.label).toBe("Connected");
    expect(connected.receivedCount).toBe(302);
    expect(connected.createdCount).toBe(299);

    const disabled = deriveHubCardStatus(def, [
      fakeConnection({ provider: "COLLEGEDUNIA", enabled: false, status: "DISABLED" }),
    ]);
    expect(disabled.status).toBe("DISABLED");

    const failedAfterSuccess = deriveHubCardStatus(def, [
      fakeConnection({
        provider: "COLLEGEDUNIA",
        status: "CONNECTED",
        enabled: true,
        last_success_at: "2026-12-04T05:49:19.806Z",
        last_failure_at: "2026-12-05T05:49:19.806Z",
      }),
    ]);
    expect(failedAfterSuccess.status).toBe("NEEDS_ATTENTION");
  });
});

describe("vendor acknowledgement helpers", () => {
  it("builds machine ack payloads without CRM identifiers", () => {
    const ack = buildVendorMachineAcknowledgement({
      receiptCode: "VR-2026-0000001",
      intakeEventId: "evt-1",
      result: "CREATED",
    });
    expect(ack.success).toBe(true);
    expect(ack.receipt_id).toBe("VR-2026-0000001");
    expect(ack.status).toBe("NEW_LEAD_CREATED");
    expect(JSON.stringify(ack)).not.toMatch(/counsellor|assigned|journey/i);
  });

  it("parses settings and gates individual / batch email queueing", () => {
    const settings = parseVendorAckSettings({
      acknowledgement: {
        enabled: true,
        individual_email: true,
        batch_summary: true,
        to_emails: ["ops@example.com"],
      },
    });
    expect(settings.enabled).toBe(true);
    expect(settings.individualEmail).toBe(true);
    expect(settings.toEmails).toEqual(["ops@example.com"]);
    expect(
      shouldQueueIndividualVendorEmail({
        ...settings,
        result: "CREATED",
      }),
    ).toBe(true);
    expect(shouldSendBatchSummaryEmail(settings)).toBe(true);
    expect(
      shouldQueueIndividualVendorEmail({
        ...settings,
        enabled: false,
        result: "CREATED",
      }),
    ).toBe(false);
  });
});

describe("vendor receipt migration", () => {
  it("expands providers, adds vendor receipt tables, and never drops intake events", () => {
    expect(migration).toContain("SHIKSHA");
    expect(migration).toContain("COLLEGEDUNIA");
    expect(migration).toContain("CAREERS360");
    expect(migration).toContain("COLLEGEDEKHO");
    expect(migration).toContain("GETMYUNI");
    expect(migration).toContain("OTHER_LEAD_SOURCE");
    expect(migration).toContain("MANUAL_IMPORT");
    expect(migration).toContain("create table if not exists public.admission_vendors");
    expect(migration).toContain("create table if not exists public.admission_integration_batches");
    expect(migration).toContain(
      "create table if not exists public.admission_vendor_receipt_counters",
    );
    expect(migration).toContain(
      "create table if not exists public.admission_vendor_acknowledgements",
    );
    expect(migration).toContain("admissions_next_vendor_receipt_code");
    expect(migration).toContain("VR-%s-%s");
    expect(migration).toContain("lpad(v_next::text, 7, '0')");
    expect(migration).toContain("admission_integration_intake_events_id_inst_uidx");
    expect(migration).toContain("admission_integration_intake_events_receipt_code_uidx");
    expect(migration).toContain("force row level security");
    expect(migration).toContain(
      "revoke all on function public.admissions_next_vendor_receipt_code(uuid)",
    );
    expect(migration).toContain("from public, anon, authenticated");
    expect(migration).toMatch(/status in \('QUEUED', 'SENT', 'FAILED', 'SKIPPED'\)/);
    expect(migration).not.toMatch(/drop table\s+.*admission_integration_intake_events/i);
  });
});

describe("integration hub UI + service wiring", () => {
  it("wires hub search, attention, coming soon, and vendor acknowledgement chrome", () => {
    expect(hubUi).toContain("Needs Attention");
    expect(hubUi).toContain("COLLEGE_INTEGRATION_HUB_PROVIDERS");
    expect(hubUi).not.toContain("Careers360");
    expect(hubUi).not.toContain("Coming Soon");
    expect(hubUi).toContain("AdmissionsErrorState");
    expect(detailUi).toContain("Provider Setup Required");
    expect(detailUi).toContain("Vendor acknowledgement");
    expect(detailUi).toContain("Connection Healthy");
    expect(detailUi).toContain("Shiksha lead intake is active.");
    expect(detailUi).toContain("Partner endpoint");
    expect(detailUi).toContain("Live Collegedunia MBA lead intake.");
    expect(guideUi).toContain("Collegedunia sends MBA enquiries to ISSM");
    expect(detailUi).toContain("createPortalConnectionAction");
    expect(detailUi).toContain("saveProgrammeMappingAction");
    expect(detailUi).toContain("/api/public/admissions/partners/collegedunia/");
    expect(guideUi).toContain("Collegedunia partner API");
    expect(panelUi).toContain("Existing Matches");
    expect(panelUi).toContain("••••••••••••");
    expect(panelUi).toContain("saveFieldMappingsAction");
    expect(panelUi).toContain("secret_api_key");
    expect(panelUi).toContain("secret_webhook_key");
  });

  it("allocates receipt codes, surfaces receiptCode, and queues vendor acks safely", () => {
    expect(leadIntake).toContain("receipt_code, vendor_id, batch_id, acknowledgement_status");
    expect(leadIntake).toContain("allocateVendorReceiptCode");
    expect(leadIntake).toContain("admissions_next_vendor_receipt_code");
    expect(engine).toContain("receiptCode: receipt.receipt_code ?? null");
    expect(websiteApi).toContain("buildVendorMachineAcknowledgement");
    expect(websiteApi).toContain("ack_status");
    expect(websiteApi).toContain("receipt_id");
    expect(vendorAckService).toContain("queueVendorAcknowledgementSafe");
    expect(vendorAckService).toContain("queueBatchAcknowledgementSafe");
    expect(vendorAckService).toContain("processVendorAcknowledgementQueue");
    expect(vendorAckService).toContain("createEmailProvider");
    expect(vendorAckService).toContain("Never throw into the intake path");
    expect(integrationsAction).toContain('revalidatePath(BASE, "layout")');
    expect(integrationsAction).toContain("createPortalConnectionAction");
    expect(integrationsAction).toContain("retryVendorAcknowledgementAction");
    expect(integrationsAction).toContain("processShikshaTestLeadAction");
    expect(integrationsAction).toContain("processShikshaMockFixture");
  });
});

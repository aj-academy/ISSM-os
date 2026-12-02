import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMISSION_INTEGRATION_PROVIDERS,
  ADMISSION_INTAKE_ERROR_CATEGORIES,
  ADMISSION_INTAKE_RESULTS,
  ADMISSION_LEAD_SOURCES,
} from "@/types/admissions";
import { toCsv, parseCsv } from "@/lib/imports/csv";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

// Supabase adapters + the dependency-injected receipt-first engine core.
const intake = `${read("src/server/services/admissions/lead-intake.ts")}\n${read(
  "src/server/services/admissions/intake/engine.ts",
)}`;
const integrations = read("src/server/services/admissions/integrations.ts");
const meta = read("src/server/services/admissions/providers/meta-lead-ads.ts");
const googleAds = read("src/server/services/admissions/providers/google-ads.ts");
const sheets = read("src/server/services/admissions/providers/google-sheets.ts");
const website = read("src/server/services/admissions/providers/website-api.ts");
const migration = read(
  "supabase/migrations/20260926140100_admissions_lead_source_integrations.sql",
);
const parseFile = read("src/server/services/imports/parse-file.ts");
const leadImport = read("src/server/services/admissions/lead-import.ts");
const types = read("src/types/admissions.ts");

describe("admissions common lead intake engine", () => {
  it("exports processAdmissionLeadIntake as the authoritative intake entry point", () => {
    expect(intake).toContain("export async function processAdmissionLeadIntake");
    expect(intake).toContain("applyFieldMappings");
    expect(intake).toContain("admissions_intake_resolve_and_create_lead");
    expect(read("src/lib/admissions/lead-intake-helpers.ts")).toContain(
      "export function applyFieldMappings",
    );
  });

  it("validates name, mobile, email, and source before create", () => {
    expect(intake).toContain("MISSING_NAME");
    expect(intake).toContain("INVALID_MOBILE");
    expect(intake).toContain("INVALID_EMAIL");
    expect(intake).toContain("INVALID_SOURCE");
    expect(intake).toContain("UNKNOWN_PROGRAMME");
    expect(intake).toContain("UNKNOWN_OFFERING");
  });

  it("deduplicates by normalized mobile/email and external lead id without overwriting primary source", () => {
    const hardening = read(
      "supabase/migrations/20260926150000_admissions_integrations_hardening.sql",
    );
    expect(hardening).toContain("DUPLICATE_MOBILE");
    expect(hardening).toContain("DUPLICATE_EMAIL");
    expect(hardening).toContain("DUPLICATE_EXTERNAL_LEAD_ID");
    expect(intake).toContain("primary source preserved");
    expect(intake).toContain("INTEGRATION_DUPLICATE");
    expect(intake).not.toMatch(/source:\s*payload\.source.*update/);
  });

  it("uses durable idempotency keys and returns CREATED/DUPLICATE/INVALID/FAILED", () => {
    expect(intake).toContain("idempotency_key");
    expect(intake).toContain("IDEMPOTENT_REPLAY");
    for (const result of ["CREATED", "DUPLICATE", "INVALID", "FAILED"]) {
      expect(ADMISSION_INTAKE_RESULTS).toContain(result);
    }
  });

  it("integrates assignment modes without re-assigning duplicates", () => {
    // Assignment modes resolve inside the institution-scoped SECURITY DEFINER RPC
    // (not via direct service_role SELECTs in lead-intake.ts).
    expect(intake).toContain('rpc("admissions_resolve_intake_assignee"');
    expect(intake).toContain("admissions_intake_assign_lead_once");
    const resolveSql = read(
      "supabase/migrations/20261112160000_admissions_intake_assignment_crm_timeline_rpcs.sql",
    );
    expect(resolveSql).toContain("ROUND_ROBIN");
    expect(resolveSql).toContain("LOAD_BALANCED");
    expect(resolveSql).toContain("PROGRAMME_BASED");
    expect(resolveSql).toContain("admissions_next_round_robin_assignee_intake");
    // Duplicate CRM branch returns before the create/assign try block.
    const dupIdx = intake.lastIndexOf('result: "DUPLICATE"');
    const createIdx = intake.indexOf("admissions_intake_resolve_and_create_lead");
    expect(dupIdx).toBeGreaterThan(-1);
    expect(createIdx).toBeGreaterThan(-1);
    expect(intake).toContain("assignCreatedLead");
  });
});

describe("admissions integration configuration + secrets", () => {
  it("defines providers and never grants secrets to authenticated", () => {
    expect(ADMISSION_INTEGRATION_PROVIDERS).toEqual([
      "META_LEAD_ADS",
      "GOOGLE_ADS_LEAD_FORMS",
      "GOOGLE_SHEETS",
      "WEBSITE_API",
    ]);
    expect(migration).toContain("admission_integration_secrets");
    expect(migration).toContain(
      "revoke all on table public.admission_integration_secrets from public, anon, authenticated",
    );
    expect(integrations).toContain("secrets_status");
    expect(integrations).toContain("Configured");
    expect(integrations).toContain("Not Configured");
  });

  it("stores secrets via service role and strips secret keys from client config", () => {
    expect(integrations).toContain("createServiceRoleClient");
    expect(integrations).toContain("upsertIntegrationSecrets");
    expect(integrations).toContain("/token|secret|password|api[_-]?key|access[_-]?token/i");
    expect(integrations).toContain("requireAdmissionsLeadOpsManager");
  });

  it("enables RLS + institution isolation on integration tables", () => {
    for (const table of [
      "admission_integrations",
      "admission_integration_field_mappings",
      "admission_integration_programme_mappings",
      "admission_integration_intake_events",
      "admission_integration_sheet_cursors",
    ]) {
      expect(migration).toContain(`alter table public.${table} enable row level security`);
      expect(migration).toContain(`alter table public.${table} force row level security`);
    }
  });
});

describe("provider adapters — Meta / Google / Sheets / Website", () => {
  it("verifies Meta webhook challenge and X-Hub-Signature-256", () => {
    expect(meta).toContain("verifyMetaWebhookChallenge");
    expect(meta).toContain("verifyMetaSignature");
    expect(read("src/app/api/webhooks/admissions/meta/[institutionId]/route.ts")).toContain(
      "x-hub-signature-256",
    );
    // Receipt first, then the common engine on the claimed receipt.
    expect(meta).toContain("engine.recordReceipt");
    expect(meta).toContain("engine.runClaimed");
    expect(meta).toContain("idempotencyKey: `meta:");
  });

  it("authenticates Google Ads with webhook key and is retry-safe", () => {
    expect(googleAds).toContain("webhook_key");
    expect(googleAds).toContain("Invalid authentication");
    expect(googleAds).toContain("`google_ads:${parsed.leadId}`");
    expect(googleAds).toContain("processAdmissionLeadIntake");
  });

  it("syncs Google Sheets with a durable cursor and skips already-processed rows", () => {
    expect(sheets).toContain("admission_integration_sheet_cursors");
    expect(sheets).toContain("last_processed_row");
    expect(sheets).toContain("syncGoogleSheetsIntegration");
    expect(sheets).toContain("LIVE GOOGLE SHEETS CONNECTION NOT VERIFIED");
    expect(sheets).toContain("processAdmissionLeadIntake");
  });

  it("protects Website API with API key, rate limit, payload size, and forced WEBSITE source", () => {
    expect(website).toContain("RATE_LIMITED");
    expect(website).toContain("PAYLOAD_TOO_LARGE");
    expect(website).toContain("UNAUTHORIZED");
    expect(website).toContain('defaultSourceForProvider("WEBSITE_API")');
    expect(website).not.toContain("SUPABASE_SECRET_KEY");
    expect(website).toContain("processAdmissionLeadIntake");
    expect(website).toContain("consumeAdmissionApiRateLimit");
  });
});

describe("manual excel/csv + mapping aliases", () => {
  it("accepts csv/xlsx/xls and maps vendor headers onto ISSM fields", () => {
    expect(parseFile).toContain("IMPORT_FILE_ALLOWED_EXT");
    expect(read("src/lib/imports/import-file-limits.ts")).toContain('".xls"');
    expect(parseFile).toContain("applyHeaderAliases");
    expect(parseFile).toContain("email_id");
    expect(parseFile).toContain("source_name");
    expect(parseFile).toContain("course");
  });

  it("provides sample CSV and XLSX templates from the college Name + Mobile schema", () => {
    expect(leadImport).toContain("getLeadImportTemplateCsv");
    expect(leadImport).toContain("getLeadImportTemplateXlsx");
    expect(leadImport).toContain("FRIENDLY_TEMPLATE_HEADERS");
    expect(leadImport).toContain("MANUAL_IMPORT");
    expect(leadImport).toContain('"Name"');
    expect(leadImport).toContain("Mobile Number");
    expect(leadImport).toContain("Only Name + Mobile Number are mandatory");
    // XLSX sample sheet label (not a second SAMPLE DATA worksheet).
    expect(leadImport).toContain('"Leads"');
    const csv = toCsv(
      [
        "Name",
        "Mobile Number",
        "Email",
        "Programme",
        "Offering",
        "Lead Source",
        "Counsellor Email",
        "Enquiry Summary",
      ],
      [
        ["Ravi", "9361489738", "", "", "", "", "", ""],
        [
          "Roja",
          "9361489739",
          "roja@gmail.com",
          "MBA",
          "",
          "Walk-in",
          "",
          "Interested in MBA",
        ],
      ],
    );
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0].name).toBe("Ravi");
    expect(rows[0].mobile_number).toBe("9361489738");
    expect(rows[1].lead_source).toBe("Walk-in");
  });

  it("extends lead sources for integrations without inventing city/campaign/priority columns", () => {
    for (const source of [
      "META_LEAD_ADS",
      "GOOGLE_ADS",
      "GOOGLE_SHEETS",
      "MANUAL_IMPORT",
    ]) {
      expect(ADMISSION_LEAD_SOURCES).toContain(source);
    }
    expect(types).toContain("external_form_or_campaign");
    expect(types).not.toMatch(/priority.*AdmissionLead[^]*city/);
  });
});

describe("intake error categories", () => {
  it("covers the documented error taxonomy", () => {
    expect(ADMISSION_INTAKE_ERROR_CATEGORIES).toEqual([
      "INVALID_DATA",
      "AUTH_ERROR",
      "PROVIDER_ERROR",
      "RATE_LIMITED",
      "INTERNAL_ERROR",
      "PERMANENT_FAILURE",
      "DUPLICATE",
      "TEST_EVENT",
      "SUCCESS",
    ]);
  });
});

import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  defaultSourceForProvider,
  loadFieldMappingsForIntake,
  loadIntegrationSecrets,
} from "@/server/services/admissions/integrations";
import {
  applyFieldMappings,
  processAdmissionLeadIntake,
} from "@/server/services/admissions/lead-intake";
import type { AdmissionLeadIntakeResult } from "@/types/admissions";

const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";

type SyncSummary = {
  rowsRead: number;
  created: number;
  duplicates: number;
  invalid: number;
  failed: number;
  lastProcessedRow: number;
  results: AdmissionLeadIntakeResult[];
  liveVerified: boolean;
  message: string;
};

async function fetchSheetRows(input: {
  accessToken: string;
  spreadsheetId: string;
  sheetName: string;
  startRow: number;
}): Promise<{ rows: string[][]; header: string[] } | null> {
  const range = encodeURIComponent(`${input.sheetName}!A${input.startRow}:Z`);
  const url = `${SHEETS_API}/${encodeURIComponent(input.spreadsheetId)}/values/${range}`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${input.accessToken}` },
  });
  if (!response.ok) {
    logger.warn("Google Sheets fetch failed", { status: response.status });
    return null;
  }
  const body = (await response.json()) as { values?: string[][] };
  const values = body.values ?? [];
  if (values.length === 0) return { rows: [], header: [] };
  // When starting at row 1, first row is header.
  if (input.startRow === 1) {
    const [header = [], ...rows] = values;
    return { header, rows };
  }
  return { header: [], rows: values };
}

/**
 * Manual "Sync Now" for Google Sheets. Reads only rows after the persisted cursor.
 * Does not schedule recurring jobs.
 */
export async function syncGoogleSheetsIntegration(integrationId: string): Promise<SyncSummary> {
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const auth = await createAuthenticatedServerClient();

  const { data: integration } = await auth
    .from("admission_integrations")
    .select("*")
    .eq("id", integrationId)
    .eq("institution_id", institutionId)
    .eq("provider", "GOOGLE_SHEETS")
    .maybeSingle();
  if (!integration) throw new AppError("NOT_FOUND", "Google Sheets integration was not found.");
  if (!integration.enabled) {
    throw new AppError("VALIDATION_ERROR", "Enable the integration before syncing.");
  }

  const config = (integration.config ?? {}) as {
    spreadsheet_id?: string;
    sheet_name?: string;
  };
  const spreadsheetId = config.spreadsheet_id?.trim() ?? "";
  const sheetName = config.sheet_name?.trim() || "Sheet1";
  if (!spreadsheetId) {
    throw new AppError("VALIDATION_ERROR", "Configure a spreadsheet id first.");
  }

  const secrets = await loadIntegrationSecrets(institutionId, integrationId);
  const accessToken = secrets.access_token ?? secrets.ACCESS_TOKEN ?? "";
  if (!accessToken) {
    return {
      rowsRead: 0,
      created: 0,
      duplicates: 0,
      invalid: 0,
      failed: 0,
      lastProcessedRow: 1,
      results: [],
      liveVerified: false,
      message: "LIVE GOOGLE SHEETS CONNECTION NOT VERIFIED — access token not configured.",
    };
  }

  const service = createServiceRoleClient();
  const { data: cursor } = await service
    .from("admission_integration_sheet_cursors")
    .select("*")
    .eq("integration_id", integrationId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  const lastProcessedRow = (cursor?.last_processed_row as number | undefined) ?? 1;
  // Row 1 is header; data starts at 2. Cursor stores last processed data row number.
  const startRow = Math.max(2, lastProcessedRow + 1);

  // Always read header from row 1 for mapping.
  const headerFetch = await fetchSheetRows({
    accessToken,
    spreadsheetId,
    sheetName,
    startRow: 1,
  });
  if (!headerFetch) {
    await auth
      .from("admission_integrations")
      .update({
        status: "ERROR",
        last_failure_at: new Date().toISOString(),
        last_error_category: "PROVIDER_ERROR",
        last_error_summary: "Google Sheets API request failed",
      })
      .eq("id", integrationId)
      .eq("institution_id", institutionId);
    return {
      rowsRead: 0,
      created: 0,
      duplicates: 0,
      invalid: 0,
      failed: 1,
      lastProcessedRow,
      results: [],
      liveVerified: false,
      message: "LIVE GOOGLE SHEETS CONNECTION NOT VERIFIED — provider request failed.",
    };
  }

  const dataFetch = await fetchSheetRows({
    accessToken,
    spreadsheetId,
    sheetName,
    startRow,
  });
  const dataRows = dataFetch?.rows ?? [];
  const header = headerFetch.header.map((h) => String(h).trim());

  const mappingsConfigured = await loadFieldMappingsForIntake(institutionId, integrationId);
  const mappings =
    mappingsConfigured.length > 0
      ? mappingsConfigured
      : header.map((h) => {
          const key = h.toLowerCase().replace(/[^a-z0-9]+/g, "_");
          const alias: Record<string, string> = {
            name: "full_name",
            student_name: "full_name",
            full_name: "full_name",
            first_name: "first_name",
            last_name: "last_name",
            phone: "mobile",
            mobile: "mobile",
            phone_number: "mobile",
            email: "email",
            email_id: "email",
            course: "programme_code",
            programme: "programme_code",
            programme_code: "programme_code",
            source: "source",
            source_name: "source",
          };
          return { external_field: h, issm_field: alias[key] ?? "ignore" };
        });

  const summary: SyncSummary = {
    rowsRead: dataRows.length,
    created: 0,
    duplicates: 0,
    invalid: 0,
    failed: 0,
    lastProcessedRow,
    results: [],
    liveVerified: true,
    message: "Sync completed.",
  };

  let rowNumber = startRow - 1;
  let durableCursor = lastProcessedRow;
  for (const cells of dataRows) {
    rowNumber += 1;
    const raw: Record<string, unknown> = {};
    header.forEach((h, idx) => {
      raw[h] = cells[idx] ?? "";
    });
    const mapped = applyFieldMappings(raw, mappings);
    const externalLeadId = `sheet:${spreadsheetId}:${sheetName}:${rowNumber}`;
    const result = await processAdmissionLeadIntake({
      institutionId,
      provider: "GOOGLE_SHEETS",
      integrationId,
      idempotencyKey: externalLeadId,
      externalLeadId,
      formOrCampaign: `${sheetName}#${rowNumber}`,
      source:
        (mapped.source as "GOOGLE_SHEETS") || defaultSourceForProvider("GOOGLE_SHEETS"),
      firstName: mapped.firstName ?? "",
      lastName: mapped.lastName ?? "",
      middleName: mapped.middleName,
      mobile: mapped.mobile ?? "",
      email: mapped.email,
      programmeCode: mapped.programmeCode,
      offeringCode: mapped.offeringCode,
      enquirySummary: mapped.enquirySummary,
      receivedAt: new Date().toISOString(),
    });
    summary.results.push(result);
    if (result.result === "CREATED") summary.created += 1;
    else if (result.result === "DUPLICATE" || result.result === "AMBIGUOUS_DUPLICATE") {
      summary.duplicates += 1;
    } else if (result.result === "INVALID") summary.invalid += 1;
    else {
      // FAILED / transient — do not advance cursor past this row so it can be retried.
      summary.failed += 1;
      summary.message =
        "Sync stopped at a transient failure; cursor left before the failed row for safe retry.";
      break;
    }
    durableCursor = rowNumber;
  }
  summary.lastProcessedRow = durableCursor;

  await service.from("admission_integration_sheet_cursors").upsert(
    {
      integration_id: integrationId,
      institution_id: institutionId,
      spreadsheet_id: spreadsheetId,
      sheet_name: sheetName,
      last_processed_row: durableCursor,
      last_sync_at: new Date().toISOString(),
      last_sync_status: summary.failed > 0 ? "PARTIAL" : "SUCCESS",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "integration_id" },
  );

  await auth
    .from("admission_integrations")
    .update({
      status: summary.failed > 0 && summary.created === 0 ? "ERROR" : "CONNECTED",
      last_success_at: new Date().toISOString(),
      last_error_category: summary.failed > 0 ? "PROVIDER_ERROR" : null,
      last_error_summary: summary.failed > 0 ? "Some rows failed during sync" : null,
    })
    .eq("id", integrationId)
    .eq("institution_id", institutionId);

  return summary;
}

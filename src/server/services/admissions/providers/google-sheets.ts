import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  GOOGLE_TOKEN_URL,
  buildGoogleServiceAccountAssertion,
  parseGoogleServiceAccount,
} from "@/lib/admissions/google-service-account";
import {
  ADMISSION_INTAKE_PROVIDER_TIMEOUT_MS,
  classifyProviderHttpFailure,
  classifyProviderNetworkFailure,
  type AdmissionIntakeProviderFailure,
} from "@/lib/admissions/intake-policy";
import { processGoogleSheetRows } from "@/lib/admissions/google-sheets-rows";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  defaultSourceForProvider,
  loadFieldMappingsForIntake,
  loadIntegrationSecrets,
} from "@/server/services/admissions/integrations";
import { processAdmissionLeadIntake } from "@/server/services/admissions/lead-intake";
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

type FetchResult =
  | { ok: true; values: string[][] }
  | { ok: false; failure: AdmissionIntakeProviderFailure };

async function fetchWithTimeout(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ADMISSION_INTAKE_PROVIDER_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Service-account JWT grant when configured; otherwise a stored access token. */
async function resolveSheetsAccessToken(
  secrets: Record<string, string>,
): Promise<{ ok: true; token: string } | { ok: false; failure: AdmissionIntakeProviderFailure } | null> {
  const account = parseGoogleServiceAccount(secrets.service_account_json ?? secrets.SERVICE_ACCOUNT_JSON);
  if (account) {
    try {
      const response = await fetchWithTimeout(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion: buildGoogleServiceAccountAssertion(account),
        }).toString(),
      });
      if (!response.ok) {
        // A rejected assertion (400 invalid_grant) is a credential problem.
        const failure =
          response.status === 400
            ? ({ result: "AUTH_ERROR", category: "AUTH_ERROR", reason: "GOOGLE_TOKEN_REJECTED" } as const)
            : classifyProviderHttpFailure(response.status, "GOOGLE_TOKEN");
        return { ok: false, failure };
      }
      const body = (await response.json().catch(() => null)) as { access_token?: unknown } | null;
      if (typeof body?.access_token !== "string") {
        return {
          ok: false,
          failure: { result: "PROVIDER_ERROR", category: "PROVIDER_ERROR", reason: "GOOGLE_TOKEN_MALFORMED" },
        };
      }
      return { ok: true, token: body.access_token };
    } catch (error) {
      return { ok: false, failure: classifyProviderNetworkFailure(error) };
    }
  }
  const token = secrets.access_token ?? secrets.ACCESS_TOKEN ?? "";
  return token ? { ok: true, token } : null;
}

async function fetchSheetValues(input: {
  accessToken: string;
  spreadsheetId: string;
  sheetName: string;
  range: string;
}): Promise<FetchResult> {
  const range = encodeURIComponent(`${input.sheetName}!${input.range}`);
  const url = `${SHEETS_API}/${encodeURIComponent(input.spreadsheetId)}/values/${range}`;
  try {
    const response = await fetchWithTimeout(url, {
      headers: { Authorization: `Bearer ${input.accessToken}` },
    });
    if (!response.ok) {
      logger.warn("Google Sheets fetch failed", { status: response.status });
      return { ok: false, failure: classifyProviderHttpFailure(response.status) };
    }
    const body = (await response.json().catch(() => null)) as { values?: unknown } | null;
    if (!body || (body.values !== undefined && !Array.isArray(body.values))) {
      return {
        ok: false,
        failure: { result: "PROVIDER_ERROR", category: "PROVIDER_ERROR", reason: "SHEETS_MALFORMED_RESPONSE" },
      };
    }
    const values = ((body.values as unknown[] | undefined) ?? []).map((row) =>
      Array.isArray(row) ? row.map((cell) => (cell == null ? "" : String(cell))) : [],
    );
    return { ok: true, values };
  } catch (error) {
    return { ok: false, failure: classifyProviderNetworkFailure(error) };
  }
}

function defaultSheetMappings(header: string[]) {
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
  return header
    .filter((h) => h.length > 0)
    .map((h) => {
      const key = h.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
      return { external_field: h, issm_field: alias[key] ?? "ignore" };
    });
}

/**
 * Manual "Sync Now" for Google Sheets. Reads only rows after the persisted
 * cursor. Does not schedule recurring jobs.
 *
 * Reliability: every row becomes a durable intake receipt (key
 * sheet:<spreadsheet>:<sheet>:<row>) before processing. Once a row's receipt
 * is durable the cursor may advance past it — a temporarily failed row keeps
 * a retry-eligible receipt (with its sanitized payload) that the Intake
 * Monitor / retry worker re-runs, so it is neither skipped nor stalls the
 * sync. Only a row whose receipt could not be stored stops the sync.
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

  const service = createServiceRoleClient();
  const markFailure = async (failure: AdmissionIntakeProviderFailure) => {
    await auth
      .from("admission_integrations")
      .update({
        status: "ERROR",
        last_failure_at: new Date().toISOString(),
        last_error_category: failure.category,
        last_error_summary: `Google Sheets request failed (${failure.reason})`,
      })
      .eq("id", integrationId)
      .eq("institution_id", institutionId);
  };

  const emptySummary = (lastProcessedRow: number, message: string, failed = 0): SyncSummary => ({
    rowsRead: 0,
    created: 0,
    duplicates: 0,
    invalid: 0,
    failed,
    lastProcessedRow,
    results: [],
    liveVerified: false,
    message,
  });

  const secrets = await loadIntegrationSecrets(institutionId, integrationId);
  const token = await resolveSheetsAccessToken(secrets);
  if (!token) {
    return emptySummary(1, "LIVE GOOGLE SHEETS CONNECTION NOT VERIFIED — credentials not configured.");
  }
  if (!token.ok) {
    await markFailure(token.failure);
    return emptySummary(1, "LIVE GOOGLE SHEETS CONNECTION NOT VERIFIED — provider authentication failed.", 1);
  }
  const accessToken = token.token;

  const { data: cursor } = await service
    .from("admission_integration_sheet_cursors")
    .select("*")
    .eq("integration_id", integrationId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  // A cursor belongs to one spreadsheet + sheet; re-pointing the integration restarts from row 2.
  const cursorMatches =
    cursor && cursor.spreadsheet_id === spreadsheetId && cursor.sheet_name === sheetName;
  const lastProcessedRow = cursorMatches ? ((cursor.last_processed_row as number | undefined) ?? 1) : 1;
  // Row 1 is header; data starts at 2. Cursor stores last processed data row number.
  const startRow = Math.max(2, lastProcessedRow + 1);

  const headerFetch = await fetchSheetValues({ accessToken, spreadsheetId, sheetName, range: "1:1" });
  if (!headerFetch.ok) {
    await markFailure(headerFetch.failure);
    return emptySummary(
      lastProcessedRow,
      "LIVE GOOGLE SHEETS CONNECTION NOT VERIFIED — provider request failed.",
      1,
    );
  }
  const header = (headerFetch.values[0] ?? []).map((h) => String(h).trim());

  const dataFetch = await fetchSheetValues({
    accessToken,
    spreadsheetId,
    sheetName,
    range: `${startRow}:${startRow + 999}`,
  });
  if (!dataFetch.ok) {
    await markFailure(dataFetch.failure);
    return emptySummary(lastProcessedRow, "Sync failed while reading rows; cursor unchanged.", 1);
  }
  const dataRows = dataFetch.values;

  const mappingsConfigured = await loadFieldMappingsForIntake(institutionId, integrationId);
  const mappings = mappingsConfigured.length > 0 ? mappingsConfigured : defaultSheetMappings(header);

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

  const rows = await processGoogleSheetRows({
    institutionId,
    integrationId,
    spreadsheetId,
    sheetName,
    header,
    dataRows,
    startRow,
    lastProcessedRow,
    mappings,
    defaultSource: defaultSourceForProvider("GOOGLE_SHEETS"),
    intake: processAdmissionLeadIntake,
  });
  const durableCursor = rows.durableCursor;
  Object.assign(summary, {
    created: rows.created,
    duplicates: rows.duplicates,
    invalid: rows.invalid,
    failed: rows.failed,
    results: rows.results,
    lastProcessedRow: durableCursor,
  });
  if (rows.stoppedEarly) {
    summary.message =
      "Sync stopped at a transient failure; cursor left before the failed row for safe retry.";
  } else if (summary.failed > 0) {
    summary.message = `Sync completed; ${summary.failed} row(s) failed temporarily and are queued for retry in the Intake Monitor.`;
  }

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

/**
 * Reads the header row only. Does not import leads or move the sync cursor.
 * A spreadsheet link is not accepted as authentication.
 */
export async function probeGoogleSheetsIntegration(integrationId: string): Promise<{
  ok: boolean;
  message: string;
  liveVerified: boolean;
}> {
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

  const config = (integration.config ?? {}) as { spreadsheet_id?: string; sheet_name?: string };
  const spreadsheetId = config.spreadsheet_id?.trim() ?? "";
  const sheetName = config.sheet_name?.trim() || "Sheet1";
  if (!spreadsheetId) {
    return {
      ok: false,
      liveVerified: false,
      message:
        "Add the spreadsheet ID and tab name first. Pasting a Google Sheet link does not connect the sheet.",
    };
  }

  const secrets = await loadIntegrationSecrets(institutionId, integrationId);
  const token = await resolveSheetsAccessToken(secrets);
  if (!token) {
    return {
      ok: false,
      liveVerified: false,
      message:
        "Save a Google service account or access token. A Sheet link does not grant ISSM access.",
    };
  }
  if (!token.ok) {
    return {
      ok: false,
      liveVerified: false,
      message: "Google did not accept the saved credential.",
    };
  }

  const headerFetch = await fetchSheetValues({
    accessToken: token.token,
    spreadsheetId,
    sheetName,
    range: "1:1",
  });
  if (!headerFetch.ok) {
    if (integration.enabled) {
      await auth
        .from("admission_integrations")
        .update({
          status: "ERROR",
          last_failure_at: new Date().toISOString(),
          last_error_category: headerFetch.failure.category,
          last_error_summary: "Google Sheets header check failed",
        })
        .eq("id", integrationId)
        .eq("institution_id", institutionId);
    }
    return {
      ok: false,
      liveVerified: false,
      message: "ISSM could not read the sheet. Check the ID, the tab name, and that the Google account can view the file.",
    };
  }

  const columns = (headerFetch.values[0] ?? []).map((cell) => String(cell).trim()).filter(Boolean);
  if (integration.enabled) {
    await auth
      .from("admission_integrations")
      .update({
        status: "CONNECTED",
        last_success_at: new Date().toISOString(),
        last_error_category: null,
        last_error_summary: null,
      })
      .eq("id", integrationId)
      .eq("institution_id", institutionId);
  }
  return {
    ok: true,
    liveVerified: true,
    message: `ISSM read the header row (${columns.length} column${columns.length === 1 ? "" : "s"}). No leads were imported.`,
  };
}

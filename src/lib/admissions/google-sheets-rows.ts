import { applyFieldMappings, resolveIntakeSource } from "@/lib/admissions/lead-intake-helpers";
import type {
  AdmissionLeadIntakePayload,
  AdmissionLeadIntakeResult,
  AdmissionLeadSource,
} from "@/types/admissions";

export type SheetRowsOutcome = {
  created: number;
  duplicates: number;
  invalid: number;
  failed: number;
  results: AdmissionLeadIntakeResult[];
  /** Last row whose receipt is durable (or that was blank); safe to persist as the cursor. */
  durableCursor: number;
  stoppedEarly: boolean;
};

export function googleSheetRowKey(spreadsheetId: string, sheetName: string, rowNumber: number) {
  return `sheet:${spreadsheetId}:${sheetName}:${rowNumber}`;
}

/**
 * Feeds sheet rows (after the cursor) into the common intake, in order.
 * The cursor only advances past a row once its receipt is durable: a row that
 * failed temporarily keeps a retry-eligible receipt, while a row whose
 * receipt could not be stored stops the pass so the next sync re-reads it.
 */
export async function processGoogleSheetRows(input: {
  institutionId: string;
  integrationId: string;
  spreadsheetId: string;
  sheetName: string;
  header: string[];
  dataRows: string[][];
  startRow: number;
  lastProcessedRow: number;
  mappings: Array<{ external_field: string; issm_field: string }>;
  defaultSource: AdmissionLeadSource;
  intake: (payload: AdmissionLeadIntakePayload) => Promise<AdmissionLeadIntakeResult>;
  now?: () => Date;
}): Promise<SheetRowsOutcome> {
  const now = input.now ?? (() => new Date());
  const outcome: SheetRowsOutcome = {
    created: 0,
    duplicates: 0,
    invalid: 0,
    failed: 0,
    results: [],
    durableCursor: input.lastProcessedRow,
    stoppedEarly: false,
  };

  let rowNumber = input.startRow - 1;
  for (const cells of input.dataRows) {
    rowNumber += 1;
    if (cells.every((cell) => !String(cell ?? "").trim())) {
      outcome.durableCursor = rowNumber;
      continue;
    }
    const raw: Record<string, unknown> = {};
    input.header.forEach((h, idx) => {
      if (h) raw[h] = cells[idx] ?? "";
    });
    const mapped = applyFieldMappings(raw, input.mappings);
    const externalLeadId = googleSheetRowKey(input.spreadsheetId, input.sheetName, rowNumber);
    const result = await input.intake({
      institutionId: input.institutionId,
      provider: "GOOGLE_SHEETS",
      integrationId: input.integrationId,
      idempotencyKey: externalLeadId,
      externalLeadId,
      formOrCampaign: `${input.sheetName}#${rowNumber}`,
      source: resolveIntakeSource(mapped.source) ?? input.defaultSource,
      firstName: mapped.firstName ?? "",
      lastName: mapped.lastName ?? "",
      middleName: mapped.middleName,
      mobile: mapped.mobile ?? "",
      email: mapped.email,
      programmeCode: mapped.programmeCode,
      offeringCode: mapped.offeringCode,
      enquirySummary: mapped.enquirySummary,
      receivedAt: now().toISOString(),
      receiptRef: { spreadsheet_id: input.spreadsheetId, sheet_name: input.sheetName, row: rowNumber },
    });
    outcome.results.push(result);

    if (!result.intakeEventId) {
      outcome.failed += 1;
      outcome.stoppedEarly = true;
      break;
    }
    if (result.result === "CREATED") outcome.created += 1;
    else if (result.result === "DUPLICATE" || result.result === "AMBIGUOUS_DUPLICATE") outcome.duplicates += 1;
    else if (result.result === "INVALID") outcome.invalid += 1;
    else if (result.result !== "TEST_EVENT") outcome.failed += 1;
    outcome.durableCursor = rowNumber;
  }
  return outcome;
}

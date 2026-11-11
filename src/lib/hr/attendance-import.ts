import { createHash } from "node:crypto";

export type HrAttendanceSourceSystem =
  | "ESSL_CSV"
  | "ESSL_XLSX"
  | "ESSL_API"
  | "SYNTHETIC_TEST";

export type HrPunchDirection = "IN" | "OUT" | "UNKNOWN" | null;

export type HrAttendanceImportRow = {
  lineNumber: number;
  vendorEmployeeCode: string;
  punchedAtRaw: string;
  punchedAt: Date | null;
  deviceCode: string | null;
  punchDirection: HrPunchDirection;
  sourceRecordId: string | null;
  contentHash: string;
  validationState: "ACCEPTED" | "DUPLICATE" | "UNMATCHED" | "INVALID";
  validationMessage: string | null;
  hrEmployeeId: string | null;
};

export type HrAttendanceImportPreview = {
  format?: "RAW_PUNCH" | "DAILY_SUMMARY";
  sourceSystem: HrAttendanceSourceSystem;
  rows: HrAttendanceImportRow[];
  acceptedCount: number;
  duplicateCount: number;
  unmatchedCount: number;
  invalidCount: number;
};

export type HrAttendanceImportSummary = {
  format?: "RAW_PUNCH" | "DAILY_SUMMARY";
  totalRecords: number;
  validRecords: number;
  duplicateRecords: number;
  unmatchedEmployeeCodes: number;
  invalidTimestamps: number;
  importableRecords: number;
  /** Daily-summary format preview metrics (absent for raw-punch CSV). */
  dailySummaries?: number;
  extractablePunches?: number;
  ambiguousEvents?: number;
  missingOutRecords?: number;
  invalidStatuses?: number;
  uniqueEmployees?: number;
  companyLabels?: string[];
  dateRange?: { from: string; to: string } | null;
  structurallyValidSummaries?: number;
  mappingBlocked?: number;
  seMarkers?: number;
};

export function summarizeAttendanceImportPreview(
  preview: HrAttendanceImportPreview,
): HrAttendanceImportSummary {
  const invalidTimestamps = preview.rows.filter(
    (row) =>
      row.validationState === "INVALID" &&
      (row.validationMessage?.toLowerCase().includes("timestamp") ||
        row.validationMessage?.toLowerCase().includes("unparseable") ||
        (!row.punchedAt && Boolean(row.vendorEmployeeCode))),
  ).length;
  return {
    format: preview.format ?? "RAW_PUNCH",
    totalRecords: preview.rows.length,
    validRecords: preview.acceptedCount,
    duplicateRecords: preview.duplicateCount,
    unmatchedEmployeeCodes: preview.unmatchedCount,
    invalidTimestamps:
      invalidTimestamps > 0 ? invalidTimestamps : preview.invalidCount,
    importableRecords: preview.acceptedCount,
  };
}

/** Reclassify ACCEPTED rows whose content hash already exists in storage. */
export function applyExistingHashDuplicates(
  preview: HrAttendanceImportPreview,
  existingHashes: Set<string>,
): HrAttendanceImportPreview {
  if (existingHashes.size === 0) return preview;
  const rows = preview.rows.map((row) => {
    if (row.validationState !== "ACCEPTED" || !row.contentHash) return row;
    if (!existingHashes.has(row.contentHash)) return row;
    return {
      ...row,
      validationState: "DUPLICATE" as const,
      validationMessage: "Duplicate of an existing stored punch",
      hrEmployeeId: row.hrEmployeeId,
    };
  });
  return {
    format: preview.format ?? "RAW_PUNCH",
    sourceSystem: preview.sourceSystem,
    rows,
    acceptedCount: rows.filter((row) => row.validationState === "ACCEPTED").length,
    duplicateCount: rows.filter((row) => row.validationState === "DUPLICATE").length,
    unmatchedCount: rows.filter((row) => row.validationState === "UNMATCHED").length,
    invalidCount: rows.filter((row) => row.validationState === "INVALID").length,
  };
}

export function buildAttendanceRawEventInserts(opts: {
  institutionId: string;
  importBatchId: string;
  sourceSystem: HrAttendanceSourceSystem;
  rows: HrAttendanceImportRow[];
}) {
  return opts.rows
    .filter((row) => row.validationState === "ACCEPTED" && row.punchedAt && row.contentHash)
    .map((row) => ({
      institution_id: opts.institutionId,
      import_batch_id: opts.importBatchId,
      source_system: opts.sourceSystem,
      device_code: row.deviceCode,
      vendor_employee_code: row.vendorEmployeeCode,
      hr_employee_id: row.hrEmployeeId,
      punched_at_raw: row.punchedAtRaw,
      punched_at: row.punchedAt!.toISOString(),
      punch_direction: row.punchDirection,
      source_record_id: row.sourceRecordId,
      content_hash: row.contentHash,
      validation_state: "ACCEPTED" as const,
    }));
}

const HEADER_ALIASES: Record<string, string[]> = {
  vendorEmployeeCode: [
    "employee code",
    "emp code",
    "employee_code",
    "empcode",
    "biometric code",
    "user id",
    "userid",
  ],
  punchedAtRaw: [
    "punch time",
    "punch_time",
    "datetime",
    "date time",
    "attendance time",
    "log time",
    "timestamp",
  ],
  deviceCode: ["device", "device id", "device_id", "device code", "terminal"],
  punchDirection: ["direction", "in out", "inout", "punch type", "status"],
  sourceRecordId: ["record id", "log id", "event id", "id"],
};

function normalizeHeader(value: string) {
  return value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

export function parseCsvText(text: string): string[][] {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .map(parseCsvLine);
}

export function detectAttendanceColumnMap(headers: string[]) {
  const normalized = headers.map(normalizeHeader);
  const map: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const idx = normalized.findIndex((header) => aliases.includes(header));
    if (idx >= 0) map[field] = idx;
  }
  return map;
}

export function parsePunchTimestamp(raw: string): Date | null {
  const value = raw.trim();
  if (!value) return null;
  // Prefer explicit ISO / SQL-like timestamps. Avoid inventing locale formats.
  const isoCandidate = value.includes("T") ? value : value.replace(" ", "T");
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

export function normalizePunchDirection(raw: string | null | undefined): HrPunchDirection {
  if (!raw || !raw.trim()) return null;
  const value = raw.trim().toUpperCase();
  if (["IN", "I", "CHECKIN", "CHECK-IN", "0"].includes(value)) return "IN";
  if (["OUT", "O", "CHECKOUT", "CHECK-OUT", "1"].includes(value)) return "OUT";
  return "UNKNOWN";
}

export function buildAttendanceContentHash(input: {
  sourceSystem: string;
  vendorEmployeeCode: string;
  punchedAtIso: string;
  deviceCode: string | null;
  punchDirection: string | null;
  sourceRecordId: string | null;
}) {
  const material = [
    input.sourceSystem,
    input.vendorEmployeeCode.trim().toLowerCase(),
    input.punchedAtIso,
    (input.deviceCode ?? "").trim().toLowerCase(),
    (input.punchDirection ?? "").trim().toUpperCase(),
    (input.sourceRecordId ?? "").trim(),
  ].join("|");
  return createHash("sha256").update(material).digest("hex");
}

export function previewAttendanceImport(opts: {
  sourceSystem: HrAttendanceSourceSystem;
  csvText: string;
  existingHashes?: Set<string>;
  employeeCodeToId?: Map<string, string>;
}): HrAttendanceImportPreview {
  const table = parseCsvText(opts.csvText);
  if (table.length < 2) {
  return {
    format: "RAW_PUNCH",
    sourceSystem: opts.sourceSystem,
    rows: [],
    acceptedCount: 0,
    duplicateCount: 0,
    unmatchedCount: 0,
    invalidCount: 1,
  };
  }

  const [headerRow, ...dataRows] = table;
  const columnMap = detectAttendanceColumnMap(headerRow);
  const rows: HrAttendanceImportRow[] = [];
  const seen = new Set<string>(opts.existingHashes ?? []);

  if (columnMap.vendorEmployeeCode == null || columnMap.punchedAtRaw == null) {
    return {
      format: "RAW_PUNCH",
      sourceSystem: opts.sourceSystem,
      rows: [
        {
          lineNumber: 1,
          vendorEmployeeCode: "",
          punchedAtRaw: "",
          punchedAt: null,
          deviceCode: null,
          punchDirection: null,
          sourceRecordId: null,
          contentHash: "",
          validationState: "INVALID",
          validationMessage:
            "Required columns not detected. Need employee code and punch timestamp headers.",
          hrEmployeeId: null,
        },
      ],
      acceptedCount: 0,
      duplicateCount: 0,
      unmatchedCount: 0,
      invalidCount: 1,
    };
  }

  dataRows.forEach((cells, index) => {
    const lineNumber = index + 2;
    const vendorEmployeeCode = (cells[columnMap.vendorEmployeeCode] ?? "").trim();
    const punchedAtRaw = (cells[columnMap.punchedAtRaw] ?? "").trim();
    const deviceCode =
      columnMap.deviceCode != null ? (cells[columnMap.deviceCode] ?? "").trim() || null : null;
    const punchDirection =
      columnMap.punchDirection != null
        ? normalizePunchDirection(cells[columnMap.punchDirection])
        : null;
    const sourceRecordId =
      columnMap.sourceRecordId != null
        ? (cells[columnMap.sourceRecordId] ?? "").trim() || null
        : null;

    const punchedAt = parsePunchTimestamp(punchedAtRaw);
    if (!vendorEmployeeCode || !punchedAt) {
      rows.push({
        lineNumber,
        vendorEmployeeCode,
        punchedAtRaw,
        punchedAt,
        deviceCode,
        punchDirection,
        sourceRecordId,
        contentHash: "",
        validationState: "INVALID",
        validationMessage: !vendorEmployeeCode
          ? "Missing employee code"
          : "Unparseable punch timestamp",
        hrEmployeeId: null,
      });
      return;
    }

    const contentHash = buildAttendanceContentHash({
      sourceSystem: opts.sourceSystem,
      vendorEmployeeCode,
      punchedAtIso: punchedAt.toISOString(),
      deviceCode,
      punchDirection,
      sourceRecordId,
    });

    if (seen.has(contentHash)) {
      rows.push({
        lineNumber,
        vendorEmployeeCode,
        punchedAtRaw,
        punchedAt,
        deviceCode,
        punchDirection,
        sourceRecordId,
        contentHash,
        validationState: "DUPLICATE",
        validationMessage: "Duplicate of an existing or earlier row",
        hrEmployeeId: null,
      });
      return;
    }
    seen.add(contentHash);

    const hrEmployeeId =
      opts.employeeCodeToId?.get(vendorEmployeeCode.toLowerCase()) ?? null;
    if (!hrEmployeeId) {
      rows.push({
        lineNumber,
        vendorEmployeeCode,
        punchedAtRaw,
        punchedAt,
        deviceCode,
        punchDirection,
        sourceRecordId,
        contentHash,
        validationState: "UNMATCHED",
        validationMessage: "No active biometric mapping for employee code",
        hrEmployeeId: null,
      });
      return;
    }

    rows.push({
      lineNumber,
      vendorEmployeeCode,
      punchedAtRaw,
      punchedAt,
      deviceCode,
      punchDirection,
      sourceRecordId,
      contentHash,
      validationState: "ACCEPTED",
      validationMessage: null,
      hrEmployeeId,
    });
  });

  return {
    format: "RAW_PUNCH",
    sourceSystem: opts.sourceSystem,
    rows,
    acceptedCount: rows.filter((row) => row.validationState === "ACCEPTED").length,
    duplicateCount: rows.filter((row) => row.validationState === "DUPLICATE").length,
    unmatchedCount: rows.filter((row) => row.validationState === "UNMATCHED").length,
    invalidCount: rows.filter((row) => row.validationState === "INVALID").length,
  };
}

/** Asia/Kolkata display helper — does not invent missing punch direction. */
export function formatPunchInKolkata(isoOrDate: string | Date) {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

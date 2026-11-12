import { createHash } from "node:crypto";
import {
  buildAttendanceContentHash,
  normalizePunchDirection,
  parseCsvText,
  type HrAttendanceImportRow,
  type HrAttendanceSourceSystem,
  type HrPunchDirection,
} from "@/lib/hr/attendance-import";

export type HrAttendanceImportFormat = "RAW_PUNCH" | "DAILY_SUMMARY";

export type HrDailySummaryReviewFlag =
  | "SE_MARKER"
  | "MISSING_OUT"
  | "SUMMARY_PUNCH_CONFLICT"
  | "AMBIGUOUS_PUNCH_TOKEN"
  | "UNMATCHED_EMPLOYEE"
  | "INVALID_DATE"
  | "INVALID_STATUS_EMPTY"
  | "COMPANY_UNMAPPED"
  | "NO_PUNCH_EXPECTED";

export type HrVerifiedPunchExtraction = {
  direction: "IN" | "OUT";
  timeRaw: string;
  punchedAt: Date;
  punchedAtRaw: string;
  tokenRaw: string;
  contentHash: string;
};

export type HrAmbiguousPunchToken = {
  tokenRaw: string;
  reason: string;
};

export type HrDailySummaryImportRow = {
  lineNumber: number;
  vendorEmployeeCode: string;
  vendorEmployeeName: string | null;
  attendanceDateRaw: string;
  attendanceDate: string | null;
  vendorDepartment: string | null;
  vendorDesignation: string | null;
  vendorCompany: string | null;
  vendorShift: string | null;
  vendorStatus: string;
  inTimeRaw: string | null;
  outTimeRaw: string | null;
  durationRaw: string | null;
  lateByRaw: string | null;
  earlyGoingByRaw: string | null;
  otRaw: string | null;
  punchRecordsRaw: string | null;
  remarkRaw: string | null;
  deviceRaw: string | null;
  branchRaw: string | null;
  rawPayload: Record<string, string>;
  sourceContentHash: string;
  summaryContentHash: string;
  extractablePunches: HrVerifiedPunchExtraction[];
  ambiguousTokens: HrAmbiguousPunchToken[];
  reviewFlags: HrDailySummaryReviewFlag[];
  validationState:
    | "ACCEPTED"
    | "DUPLICATE"
    | "UNMATCHED"
    | "INVALID"
    | "NEEDS_REVIEW"
    | "BLOCKED_MAPPING";
  /** Structurally valid vendor summary (date+status+code) independent of campus mapping. */
  structurallyValid: boolean;
  /** Punch extraction needs human review (SE / ambiguous / missing OUT / conflict). */
  punchReviewNeeded: boolean;
  validationMessage: string | null;
  hrEmployeeId: string | null;
  proposedCampusId: string | null;
  companyMappingStatus: "UNREVIEWED" | "APPROVED" | "REJECTED" | "MISSING";
};

export type HrDailySummaryImportPreview = {
  format: "DAILY_SUMMARY";
  sourceSystem: HrAttendanceSourceSystem;
  rows: HrDailySummaryImportRow[];
  punchRows: HrAttendanceImportRow[];
  acceptedCount: number;
  duplicateCount: number;
  unmatchedCount: number;
  invalidCount: number;
  needsReviewCount: number;
  blockedMappingCount: number;
  structurallyValidCount: number;
  dailySummaryCount: number;
  extractablePunchCount: number;
  ambiguousEventCount: number;
  missingOutCount: number;
  seMarkerCount: number;
  uniqueEmployeeCodes: string[];
  companyLabels: string[];
  dateRange: { from: string; to: string } | null;
  reportingPeriod: { from: string; to: string } | null;
};

export type HrDailySummaryImportSummary = {
  format: "DAILY_SUMMARY";
  totalRecords: number;
  dailySummaries: number;
  extractablePunches: number;
  ambiguousEvents: number;
  unmatchedEmployeeCodes: number;
  duplicateRecords: number;
  missingOutRecords: number;
  invalidTimestamps: number;
  invalidStatuses: number;
  /** Rows eligible for commit (ACCEPTED + NEEDS_REVIEW with approved company map). */
  importableRecords: number;
  structurallyValidSummaries: number;
  mappingBlocked: number;
  seMarkers: number;
  uniqueEmployees: number;
  companyLabels: string[];
  dateRange: { from: string; to: string } | null;
  /** Compatibility with raw-punch summary UI. */
  validRecords: number;
};

const DAILY_SUMMARY_HEADER_ALIASES: Record<string, string[]> = {
  vendorEmployeeCode: [
    "employee code",
    "emp code",
    "employee_code",
    "empcode",
    "biometric code",
    "user id",
    "userid",
  ],
  vendorEmployeeName: ["employee name", "emp name", "name", "employee"],
  attendanceDate: ["date", "attendance date", "attendance_date", "att date"],
  vendorDepartment: ["department", "dept"],
  // Vendor spelling "Degination" is intentional and must be accepted.
  vendorDesignation: ["designation", "degination", "desig", "designation name"],
  vendorCompany: ["company", "company name", "organisation", "organization"],
  vendorShift: ["shift", "shift code", "shift name"],
  vendorStatus: ["status", "attendance status", "day status"],
  inTimeRaw: ["in time", "intime", "in_time", "check in", "check-in"],
  outTimeRaw: ["out time", "outtime", "out_time", "check out", "check-out"],
  durationRaw: ["duration", "worked hours", "total hours", "hours"],
  lateByRaw: ["late by", "lateby", "late"],
  earlyGoingByRaw: ["early going by", "early going", "early by", "earlygoingby"],
  otRaw: ["ot", "overtime", "ot hours"],
  punchRecordsRaw: ["punch records", "punch record", "punchrecords", "punches"],
  remarkRaw: ["remark", "remarks", "note", "notes"],
  deviceRaw: ["device", "device id", "device code", "terminal"],
  branchRaw: ["branch", "location", "work location", "site"],
};

function normalizeHeader(value: string) {
  return value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

export function detectDailySummaryColumnMap(headers: string[]) {
  const normalized = headers.map(normalizeHeader);
  const map: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(DAILY_SUMMARY_HEADER_ALIASES)) {
    const idx = normalized.findIndex((header) => aliases.includes(header));
    if (idx >= 0) map[field] = idx;
  }
  return map;
}

/** Detect eSSL daily muster / Punch Records CSV vs raw punch CSV. */
export function detectAttendanceImportFormat(csvText: string): HrAttendanceImportFormat {
  const table = parseCsvText(csvText);
  if (table.length < 1) return "RAW_PUNCH";
  const headers = table[0]!.map(normalizeHeader);
  const hasPunchRecords = headers.some((h) => h === "punch records" || h === "punch record");
  const hasDegination = headers.some((h) => h === "degination" || h === "designation");
  const hasDate = headers.includes("date") || headers.includes("attendance date");
  const hasStatus = headers.includes("status") || headers.includes("attendance status");
  const hasPunchTime = headers.some((h) =>
    ["punch time", "datetime", "date time", "log time", "timestamp", "attendance time"].includes(h),
  );
  if (hasPunchRecords || (hasDate && hasStatus && hasDegination && !hasPunchTime)) {
    return "DAILY_SUMMARY";
  }
  if (hasDate && hasStatus && !hasPunchTime && headers.some((h) => h.includes("employee"))) {
    return "DAILY_SUMMARY";
  }
  return "RAW_PUNCH";
}

/**
 * Parse vendor date as DD-MM-YYYY explicitly.
 * Also accepts DD/MM/YYYY. Does not accept MM-DD-YYYY or locale guessing.
 */
export function parseEsslDateDDMMYYYY(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const match = value.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseTimeOnDate(attendanceDate: string, timeRaw: string): Date | null {
  const cleaned = timeRaw.trim().replace(/\./g, ":");
  const match = cleaned.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] != null ? Number(match[3]) : 0;
  const meridiem = match[4]?.toLowerCase();
  if (meridiem === "pm" && hour < 12) hour += 12;
  if (meridiem === "am" && hour === 12) hour = 0;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const [y, m, d] = attendanceDate.split("-").map(Number);
  // Interpret vendor wall clock as Asia/Kolkata (+05:30) without DST.
  const utcMs = Date.UTC(y!, m! - 1, d!, hour, minute, second) - 5.5 * 60 * 60 * 1000;
  const date = new Date(utcMs);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Split vendor Punch Records into discrete tokens.
 * Supports classic ,|; delimiters and the verified eSSL space-separated pattern:
 *   09:03:in(ISSM C1) 18:00:out(ISSM C1)
 * Only splits at a closing parenthesis followed by whitespace and a time token.
 * Does not invent tokens from arbitrary whitespace.
 */
export function splitPunchTokens(punchRecordsRaw: string): string[] {
  const trimmed = punchRecordsRaw.trim();
  if (!trimmed) return [];

  const primary = trimmed
    .split(/[,|;]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  const tokens: string[] = [];
  for (const part of primary) {
    // Boundary: ") " immediately before HH:MM… (vendor multi-punch shape).
    const spaceSplit = part
      .split(/(?<=\))\s+(?=\d{1,2}:\d{2})/)
      .map((piece) => piece.trim())
      .filter(Boolean);
    if (spaceSplit.length > 1) {
      tokens.push(...spaceSplit);
      continue;
    }
    // Boundary without paren: "09:15:in 18:00:out"
    const bareSplit = part
      .split(/(?<=\b(?:in|out|i|o)\b)\s+(?=\d{1,2}:\d{2})/i)
      .map((piece) => piece.trim())
      .filter(Boolean);
    tokens.push(...(bareSplit.length > 1 ? bareSplit : [part]));
  }
  return tokens;
}

/**
 * Extract punches only when direction + timestamp are explicitly verified.
 * SE / unknown tokens become ambiguous flags — never inferred IN/OUT.
 */
export function parseVerifiedPunchRecords(opts: {
  punchRecordsRaw: string | null | undefined;
  attendanceDate: string;
  sourceSystem: string;
  vendorEmployeeCode: string;
  deviceCode: string | null;
}): {
  extractable: HrVerifiedPunchExtraction[];
  ambiguous: HrAmbiguousPunchToken[];
  hasSeMarker: boolean;
} {
  const extractable: HrVerifiedPunchExtraction[] = [];
  const ambiguous: HrAmbiguousPunchToken[] = [];
  let hasSeMarker = false;
  const raw = opts.punchRecordsRaw?.trim() ?? "";
  if (!raw) return { extractable, ambiguous, hasSeMarker };

  for (const token of splitPunchTokens(raw)) {
    const upper = token.toUpperCase();
    if (/\bSE\b/.test(upper) || upper.includes(":SE") || upper.endsWith("SE")) {
      hasSeMarker = true;
      ambiguous.push({
        tokenRaw: token,
        reason: "SE marker present — vendor clarification required before treating as punch",
      });
      continue;
    }

    // Common eSSL Soft shapes: "09:15:in", "09:15:IN(MB20)", "09:15 In", "IN 09:15"
    const directed =
      token.match(
        /^(\d{1,2}:\d{2}(?::\d{2})?)\s*[:\s-]?\s*(IN|OUT|I|O|CHECK[\s-]?IN|CHECK[\s-]?OUT)\b(?:\s*\([^)]*\))?$/i,
      ) ??
      token.match(
        /^(IN|OUT|I|O|CHECK[\s-]?IN|CHECK[\s-]?OUT)\s*[:\s-]?\s*(\d{1,2}:\d{2}(?::\d{2})?)\b(?:\s*\([^)]*\))?$/i,
      );

    if (!directed) {
      ambiguous.push({
        tokenRaw: token,
        reason: "Punch token lacks verified direction and timestamp",
      });
      continue;
    }

    const timePart = directed[1]!.match(/^\d/) ? directed[1]! : directed[2]!;
    const dirPart = directed[1]!.match(/^\d/) ? directed[2]! : directed[1]!;
    const direction = normalizePunchDirection(dirPart);
    if (direction !== "IN" && direction !== "OUT") {
      ambiguous.push({
        tokenRaw: token,
        reason: "Punch direction is not a verified IN/OUT value",
      });
      continue;
    }

    const punchedAt = parseTimeOnDate(opts.attendanceDate, timePart);
    if (!punchedAt) {
      ambiguous.push({
        tokenRaw: token,
        reason: "Punch timestamp could not be parsed against attendance date",
      });
      continue;
    }

    const punchedAtRaw = `${opts.attendanceDate} ${timePart}`;
    const contentHash = buildAttendanceContentHash({
      sourceSystem: opts.sourceSystem,
      vendorEmployeeCode: opts.vendorEmployeeCode,
      punchedAtIso: punchedAt.toISOString(),
      deviceCode: opts.deviceCode,
      punchDirection: direction,
      sourceRecordId: `punch-records:${token}`,
    });

    extractable.push({
      direction,
      timeRaw: timePart,
      punchedAt,
      punchedAtRaw,
      tokenRaw: token,
      contentHash,
    });
  }

  return { extractable, ambiguous, hasSeMarker };
}

function statusImpliesNoPunch(status: string) {
  const normalized = status.trim().toLowerCase().replace(/\s+/g, "");
  return (
    normalized === "absent" ||
    normalized.startsWith("absent(") ||
    normalized === "weeklyoff" ||
    normalized.startsWith("weeklyoff") ||
    normalized === "weekoff" ||
    normalized === "wo" ||
    normalized === "holiday" ||
    normalized === "leaveday" ||
    normalized === "leave"
  );
}

function statusImpliesMissingOut(status: string) {
  const normalized = status
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/½/g, "half");
  return (
    normalized.includes("nooutpunch") ||
    normalized.includes("noout") ||
    normalized === "mispunch" ||
    normalized.includes("halfday") ||
    normalized.includes("halfpresent")
  );
}

function punchReviewFlagsOf(flags: HrDailySummaryReviewFlag[]) {
  return (
    flags.includes("SE_MARKER") ||
    flags.includes("MISSING_OUT") ||
    flags.includes("SUMMARY_PUNCH_CONFLICT") ||
    flags.includes("AMBIGUOUS_PUNCH_TOKEN")
  );
}

export function buildDailySummaryContentHash(input: {
  sourceSystem: string;
  vendorEmployeeCode: string;
  attendanceDate: string;
  vendorStatus: string;
  punchRecordsRaw: string | null;
  inTimeRaw: string | null;
  outTimeRaw: string | null;
  vendorCompany: string | null;
  vendorShift: string | null;
}) {
  const material = [
    "DAILY_SUMMARY",
    input.sourceSystem,
    input.vendorEmployeeCode.trim().toLowerCase(),
    input.attendanceDate,
    input.vendorStatus.trim(),
    (input.punchRecordsRaw ?? "").trim(),
    (input.inTimeRaw ?? "").trim(),
    (input.outTimeRaw ?? "").trim(),
    (input.vendorCompany ?? "").trim().toLowerCase(),
    (input.vendorShift ?? "").trim().toUpperCase(),
  ].join("|");
  return createHash("sha256").update(material).digest("hex");
}

export function buildSourceRowContentHash(input: {
  sourceSystem: string;
  lineNumber: number;
  rawPayload: Record<string, string>;
}) {
  const ordered = Object.keys(input.rawPayload)
    .sort()
    .map((key) => `${key}=${input.rawPayload[key] ?? ""}`)
    .join("&");
  const material = [
    "SOURCE_ROW",
    input.sourceSystem,
    String(input.lineNumber),
    ordered,
  ].join("|");
  return createHash("sha256").update(material).digest("hex");
}

export type VendorCompanyMapLookup = Map<
  string,
  { campusId: string | null; mappingStatus: "UNREVIEWED" | "APPROVED" | "REJECTED" }
>;

export function summarizeDailySummaryImportPreview(
  preview: HrDailySummaryImportPreview,
): HrDailySummaryImportSummary {
  const invalidTimestamps = preview.rows.filter((row) =>
    row.reviewFlags.includes("INVALID_DATE"),
  ).length;
  const invalidStatuses = preview.rows.filter((row) =>
    row.reviewFlags.includes("INVALID_STATUS_EMPTY"),
  ).length;
  return {
    format: "DAILY_SUMMARY",
    totalRecords: preview.rows.length,
    dailySummaries: preview.dailySummaryCount,
    extractablePunches: preview.extractablePunchCount,
    ambiguousEvents: preview.ambiguousEventCount,
    unmatchedEmployeeCodes: preview.unmatchedCount,
    duplicateRecords: preview.duplicateCount,
    missingOutRecords: preview.missingOutCount,
    invalidTimestamps,
    invalidStatuses,
    importableRecords: preview.acceptedCount + preview.needsReviewCount,
    structurallyValidSummaries: preview.structurallyValidCount,
    mappingBlocked: preview.blockedMappingCount,
    seMarkers: preview.seMarkerCount,
    uniqueEmployees: preview.uniqueEmployeeCodes.length,
    companyLabels: preview.companyLabels,
    dateRange: preview.dateRange,
    validRecords: preview.structurallyValidCount,
  };
}

/** Reclassify ACCEPTED/NEEDS_REVIEW summaries whose content hash already exists. */
export function applyExistingDailySummaryHashDuplicates(
  preview: HrDailySummaryImportPreview,
  existingHashes: Set<string>,
): HrDailySummaryImportPreview {
  if (existingHashes.size === 0) return preview;
  const rows = preview.rows.map((row) => {
    if (
      (row.validationState !== "ACCEPTED" &&
        row.validationState !== "NEEDS_REVIEW" &&
        row.validationState !== "BLOCKED_MAPPING") ||
      !row.summaryContentHash
    ) {
      return row;
    }
    if (!existingHashes.has(row.summaryContentHash)) return row;
    return {
      ...row,
      validationState: "DUPLICATE" as const,
      validationMessage: "Duplicate of an existing stored daily summary",
    };
  });
  return recountDailyPreview(preview.sourceSystem, rows, preview.punchRows);
}

function recountDailyPreview(
  sourceSystem: HrAttendanceSourceSystem,
  rows: HrDailySummaryImportRow[],
  punchRowsSeed?: HrAttendanceImportRow[],
): HrDailySummaryImportPreview {
  const dates = rows
    .map((row) => row.attendanceDate)
    .filter((value): value is string => Boolean(value))
    .sort();
  const dateRange =
    dates.length > 0 ? { from: dates[0]!, to: dates[dates.length - 1]! } : null;
  const uniqueEmployeeCodes = [
    ...new Set(
      rows.map((row) => row.vendorEmployeeCode.trim()).filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const companyLabels = [
    ...new Set(
      rows.map((row) => row.vendorCompany?.trim()).filter(Boolean) as string[],
    ),
  ].sort((a, b) => a.localeCompare(b));

  const punchRows =
    punchRowsSeed ??
    rows.flatMap((row) =>
      row.extractablePunches.map((punch, index) => ({
        lineNumber: row.lineNumber,
        vendorEmployeeCode: row.vendorEmployeeCode,
        punchedAtRaw: punch.punchedAtRaw,
        punchedAt: punch.punchedAt,
        deviceCode: row.deviceRaw,
        punchDirection: punch.direction as HrPunchDirection,
        sourceRecordId: `daily-summary:${row.summaryContentHash}:${index}`,
        contentHash: punch.contentHash,
        validationState:
          row.validationState === "ACCEPTED" || row.validationState === "NEEDS_REVIEW"
            ? row.hrEmployeeId
              ? ("ACCEPTED" as const)
              : ("UNMATCHED" as const)
            : row.validationState === "DUPLICATE"
              ? ("DUPLICATE" as const)
              : row.validationState === "BLOCKED_MAPPING"
                ? ("INVALID" as const)
                : ("INVALID" as const),
        validationMessage:
          row.validationState === "ACCEPTED" || row.validationState === "NEEDS_REVIEW"
            ? row.hrEmployeeId
              ? null
              : "No active biometric mapping for employee code"
            : row.validationState === "BLOCKED_MAPPING"
              ? "Company/campus mapping not approved — punch not imported"
              : row.validationMessage,
        hrEmployeeId: row.hrEmployeeId,
      })),
    );

  return {
    format: "DAILY_SUMMARY",
    sourceSystem,
    rows,
    punchRows,
    acceptedCount: rows.filter((row) => row.validationState === "ACCEPTED").length,
    duplicateCount: rows.filter((row) => row.validationState === "DUPLICATE").length,
    unmatchedCount: rows.filter((row) => row.validationState === "UNMATCHED").length,
    invalidCount: rows.filter((row) => row.validationState === "INVALID").length,
    needsReviewCount: rows.filter((row) => row.validationState === "NEEDS_REVIEW").length,
    blockedMappingCount: rows.filter((row) => row.validationState === "BLOCKED_MAPPING").length,
    structurallyValidCount: rows.filter((row) => row.structurallyValid).length,
    dailySummaryCount: rows.filter(
      (row) =>
        row.validationState === "ACCEPTED" ||
        row.validationState === "NEEDS_REVIEW" ||
        row.validationState === "BLOCKED_MAPPING" ||
        row.validationState === "UNMATCHED",
    ).length,
    // Preview metric: verified punch tokens found (even when company mapping still blocks commit).
    extractablePunchCount: rows
      .filter(
        (row) =>
          row.structurallyValid &&
          row.validationState !== "DUPLICATE" &&
          row.validationState !== "INVALID",
      )
      .reduce((sum, row) => sum + row.extractablePunches.length, 0),
    ambiguousEventCount: rows.reduce((sum, row) => sum + row.ambiguousTokens.length, 0),
    missingOutCount: rows.filter((row) => row.reviewFlags.includes("MISSING_OUT")).length,
    seMarkerCount: rows.filter((row) => row.reviewFlags.includes("SE_MARKER")).length,
    uniqueEmployeeCodes,
    companyLabels,
    dateRange,
    reportingPeriod: dateRange,
  };
}

export function previewDailySummaryImport(opts: {
  sourceSystem: HrAttendanceSourceSystem;
  csvText: string;
  existingHashes?: Set<string>;
  existingPunchHashes?: Set<string>;
  employeeCodeToId?: Map<string, string>;
  companyMaps?: VendorCompanyMapLookup;
}): HrDailySummaryImportPreview {
  const table = parseCsvText(opts.csvText);
  if (table.length < 2) {
    return recountDailyPreview(opts.sourceSystem, [
      {
        lineNumber: 1,
        vendorEmployeeCode: "",
        vendorEmployeeName: null,
        attendanceDateRaw: "",
        attendanceDate: null,
        vendorDepartment: null,
        vendorDesignation: null,
        vendorCompany: null,
        vendorShift: null,
        vendorStatus: "",
        inTimeRaw: null,
        outTimeRaw: null,
        durationRaw: null,
        lateByRaw: null,
        earlyGoingByRaw: null,
        otRaw: null,
        punchRecordsRaw: null,
        remarkRaw: null,
        deviceRaw: null,
        branchRaw: null,
        rawPayload: {},
        sourceContentHash: "",
        summaryContentHash: "",
        extractablePunches: [],
        ambiguousTokens: [],
        reviewFlags: ["INVALID_STATUS_EMPTY"],
        validationState: "INVALID",
        structurallyValid: false,
        punchReviewNeeded: false,
        validationMessage: "CSV has no data rows.",
        hrEmployeeId: null,
        proposedCampusId: null,
        companyMappingStatus: "MISSING",
      },
    ]);
  }

  const [headerRow, ...dataRows] = table;
  const columnMap = detectDailySummaryColumnMap(headerRow);
  if (columnMap.vendorEmployeeCode == null || columnMap.attendanceDate == null) {
    return recountDailyPreview(opts.sourceSystem, [
      {
        lineNumber: 1,
        vendorEmployeeCode: "",
        vendorEmployeeName: null,
        attendanceDateRaw: "",
        attendanceDate: null,
        vendorDepartment: null,
        vendorDesignation: null,
        vendorCompany: null,
        vendorShift: null,
        vendorStatus: "",
        inTimeRaw: null,
        outTimeRaw: null,
        durationRaw: null,
        lateByRaw: null,
        earlyGoingByRaw: null,
        otRaw: null,
        punchRecordsRaw: null,
        remarkRaw: null,
        deviceRaw: null,
        branchRaw: null,
        rawPayload: {},
        sourceContentHash: "",
        summaryContentHash: "",
        extractablePunches: [],
        ambiguousTokens: [],
        reviewFlags: ["INVALID_STATUS_EMPTY"],
        validationState: "INVALID",
        structurallyValid: false,
        punchReviewNeeded: false,
        validationMessage:
          "Required daily-summary columns not detected. Need Employee Code and Date (DD-MM-YYYY).",
        hrEmployeeId: null,
        proposedCampusId: null,
        companyMappingStatus: "MISSING",
      },
    ]);
  }

  const seen = new Set<string>(opts.existingHashes ?? []);
  const seenPunches = new Set<string>(opts.existingPunchHashes ?? []);
  const rows: HrDailySummaryImportRow[] = [];

  dataRows.forEach((cells, index) => {
    const lineNumber = index + 2;
    const rawPayload: Record<string, string> = {};
    headerRow.forEach((header, headerIndex) => {
      rawPayload[header] = (cells[headerIndex] ?? "").trim();
    });

    const cell = (field: string) =>
      columnMap[field] != null ? (cells[columnMap[field]!] ?? "").trim() : "";

    const vendorEmployeeCode = cell("vendorEmployeeCode");
    const attendanceDateRaw = cell("attendanceDate");
    const vendorStatus = cell("vendorStatus");
    const vendorCompany = cell("vendorCompany") || null;
    const vendorShift = cell("vendorShift") || null;
    const punchRecordsRaw = cell("punchRecordsRaw") || null;
    const inTimeRaw = cell("inTimeRaw") || null;
    const outTimeRaw = cell("outTimeRaw") || null;
    const deviceRaw = cell("deviceRaw") || null;

    const attendanceDate = parseEsslDateDDMMYYYY(attendanceDateRaw);
    const reviewFlags: HrDailySummaryReviewFlag[] = [];
    const companyKey = (vendorCompany ?? "").trim().toLowerCase();
    const companyMap = companyKey ? opts.companyMaps?.get(companyKey) : undefined;
    const companyMappingStatus: "UNREVIEWED" | "APPROVED" | "REJECTED" | "MISSING" =
      !vendorCompany
        ? "MISSING"
        : companyMap?.mappingStatus ?? "MISSING";
    if (!vendorCompany || companyMappingStatus !== "APPROVED") {
      reviewFlags.push("COMPANY_UNMAPPED");
    }

    if (!vendorStatus) reviewFlags.push("INVALID_STATUS_EMPTY");
    if (!attendanceDate) reviewFlags.push("INVALID_DATE");

    const hrEmployeeId =
      opts.employeeCodeToId?.get(vendorEmployeeCode.toLowerCase()) ?? null;
    if (vendorEmployeeCode && !hrEmployeeId) {
      reviewFlags.push("UNMATCHED_EMPLOYEE");
    }

    let extractablePunches: HrVerifiedPunchExtraction[] = [];
    let ambiguousTokens: HrAmbiguousPunchToken[] = [];

    const noPunchExpected = statusImpliesNoPunch(vendorStatus);
    if (noPunchExpected) {
      reviewFlags.push("NO_PUNCH_EXPECTED");
      // Do not treat Absent / WeeklyOff as punch events, even if residual text exists.
      if (punchRecordsRaw) {
        ambiguousTokens.push({
          tokenRaw: punchRecordsRaw,
          reason: "Status indicates non-working / absent day — punch records not extracted",
        });
      }
    } else if (attendanceDate && vendorEmployeeCode) {
      const parsed = parseVerifiedPunchRecords({
        punchRecordsRaw,
        attendanceDate,
        sourceSystem: opts.sourceSystem,
        vendorEmployeeCode,
        deviceCode: deviceRaw,
      });
      extractablePunches = parsed.extractable.filter((punch) => {
        if (seenPunches.has(punch.contentHash)) {
          ambiguousTokens.push({
            tokenRaw: punch.tokenRaw,
            reason: "Duplicate punch content hash",
          });
          return false;
        }
        seenPunches.add(punch.contentHash);
        return true;
      });
      ambiguousTokens = [...ambiguousTokens, ...parsed.ambiguous];
      if (parsed.hasSeMarker) reviewFlags.push("SE_MARKER");
    }

    const hasVerifiedOut = extractablePunches.some((punch) => punch.direction === "OUT");
    const hasVerifiedIn = extractablePunches.some((punch) => punch.direction === "IN");
    if (
      !noPunchExpected &&
      (statusImpliesMissingOut(vendorStatus) ||
        (hasVerifiedIn && !hasVerifiedOut) ||
        (Boolean(inTimeRaw) && !outTimeRaw && !hasVerifiedOut))
    ) {
      reviewFlags.push("MISSING_OUT");
    }

    // Conflict: summary In/Out present but no verified extractable punches with same clock.
    if (!noPunchExpected && (inTimeRaw || outTimeRaw) && extractablePunches.length === 0 && punchRecordsRaw) {
      reviewFlags.push("SUMMARY_PUNCH_CONFLICT");
    }
    if (ambiguousTokens.length > 0) {
      reviewFlags.push("AMBIGUOUS_PUNCH_TOKEN");
    }

    const sourceContentHash = buildSourceRowContentHash({
      sourceSystem: opts.sourceSystem,
      lineNumber,
      rawPayload,
    });
    const summaryContentHash = attendanceDate
      ? buildDailySummaryContentHash({
          sourceSystem: opts.sourceSystem,
          vendorEmployeeCode,
          attendanceDate,
          vendorStatus: vendorStatus || "",
          punchRecordsRaw,
          inTimeRaw,
          outTimeRaw,
          vendorCompany,
          vendorShift,
        })
      : "";

    const structurallyValid = Boolean(vendorEmployeeCode && attendanceDate && vendorStatus);
    const punchReviewNeeded = punchReviewFlagsOf(reviewFlags);
    const mappingBlocked = companyMappingStatus !== "APPROVED";

    const baseRow = {
      lineNumber,
      vendorEmployeeCode,
      vendorEmployeeName: cell("vendorEmployeeName") || null,
      attendanceDateRaw,
      attendanceDate,
      vendorDepartment: cell("vendorDepartment") || null,
      vendorDesignation: cell("vendorDesignation") || null,
      vendorCompany,
      vendorShift,
      vendorStatus,
      inTimeRaw,
      outTimeRaw,
      durationRaw: cell("durationRaw") || null,
      lateByRaw: cell("lateByRaw") || null,
      earlyGoingByRaw: cell("earlyGoingByRaw") || null,
      otRaw: cell("otRaw") || null,
      punchRecordsRaw,
      remarkRaw: cell("remarkRaw") || null,
      deviceRaw,
      branchRaw: cell("branchRaw") || null,
      rawPayload,
      sourceContentHash,
      summaryContentHash,
      ambiguousTokens,
      reviewFlags,
      structurallyValid,
      punchReviewNeeded,
      proposedCampusId: companyMap?.campusId ?? null,
      companyMappingStatus,
    };

    if (!structurallyValid) {
      rows.push({
        ...baseRow,
        extractablePunches: [],
        validationState: "INVALID",
        validationMessage: !vendorEmployeeCode
          ? "Missing employee code"
          : !attendanceDate
            ? "Date must be DD-MM-YYYY"
            : "Missing vendor status",
        hrEmployeeId: null,
      });
      return;
    }

    if (seen.has(summaryContentHash)) {
      rows.push({
        ...baseRow,
        extractablePunches: [],
        validationState: "DUPLICATE",
        validationMessage: "Duplicate of an existing or earlier daily summary row",
        hrEmployeeId,
      });
      return;
    }
    seen.add(summaryContentHash);

    if (!hrEmployeeId) {
      rows.push({
        ...baseRow,
        extractablePunches,
        validationState: "UNMATCHED",
        validationMessage: "No active biometric mapping for employee code",
        hrEmployeeId: null,
      });
      return;
    }

    // Mapping readiness is separate from punch validity.
    if (mappingBlocked) {
      rows.push({
        ...baseRow,
        extractablePunches,
        validationState: "BLOCKED_MAPPING",
        validationMessage: punchReviewNeeded
          ? `Company/campus mapping not approved. Punch review also required: ${[...new Set(reviewFlags.filter((f) => f !== "COMPANY_UNMAPPED"))].join(", ") || "none"}`
          : "Company/campus mapping not approved — summary is structurally valid but blocked from committed import",
        hrEmployeeId,
      });
      return;
    }

    rows.push({
      ...baseRow,
      extractablePunches,
      validationState: punchReviewNeeded ? "NEEDS_REVIEW" : "ACCEPTED",
      validationMessage: punchReviewNeeded
        ? `Punch review flags: ${[...new Set(reviewFlags.filter((f) => f !== "COMPANY_UNMAPPED" && f !== "NO_PUNCH_EXPECTED"))].join(", ")}`
        : null,
      hrEmployeeId,
    });
  });

  return recountDailyPreview(opts.sourceSystem, rows);
}

export function buildDailySummaryInserts(opts: {
  institutionId: string;
  importBatchId: string;
  rows: HrDailySummaryImportRow[];
  sourceRowIdByHash: Map<string, string>;
  reportingPeriod: { from: string; to: string } | null;
}) {
  return opts.rows
    .filter(
      (row) =>
        (row.validationState === "ACCEPTED" ||
          row.validationState === "NEEDS_REVIEW") &&
        row.attendanceDate &&
        row.summaryContentHash,
    )
    .map((row) => ({
      institution_id: opts.institutionId,
      import_batch_id: opts.importBatchId,
      source_row_id: opts.sourceRowIdByHash.get(row.sourceContentHash) ?? null,
      vendor_employee_code: row.vendorEmployeeCode,
      hr_employee_id: row.hrEmployeeId,
      attendance_date: row.attendanceDate,
      vendor_employee_name: row.vendorEmployeeName,
      vendor_department: row.vendorDepartment,
      vendor_designation: row.vendorDesignation,
      vendor_company: row.vendorCompany,
      vendor_shift: row.vendorShift,
      vendor_status: row.vendorStatus,
      in_time_raw: row.inTimeRaw,
      out_time_raw: row.outTimeRaw,
      duration_raw: row.durationRaw,
      late_by_raw: row.lateByRaw,
      early_going_by_raw: row.earlyGoingByRaw,
      ot_raw: row.otRaw,
      punch_records_raw: row.punchRecordsRaw,
      remark_raw: row.remarkRaw,
      device_raw: row.deviceRaw,
      branch_raw: row.branchRaw,
      reporting_period_start: opts.reportingPeriod?.from ?? null,
      reporting_period_end: opts.reportingPeriod?.to ?? null,
      review_flags: row.reviewFlags,
      validation_state: row.validationState,
      content_hash: row.summaryContentHash,
    }));
}

export function buildSourceRowInserts(opts: {
  institutionId: string;
  importBatchId: string;
  rows: HrDailySummaryImportRow[];
}) {
  return opts.rows
    .filter((row) => row.sourceContentHash)
    .map((row) => ({
      institution_id: opts.institutionId,
      import_batch_id: opts.importBatchId,
      line_number: row.lineNumber,
      vendor_employee_code: row.vendorEmployeeCode || null,
      attendance_date: row.attendanceDate,
      raw_payload: row.rawPayload,
      content_hash: row.sourceContentHash,
    }));
}

export function filterDailySummaryPreviewRows(
  rows: HrDailySummaryImportRow[],
  opts: {
    flag?: string;
    validationState?: string;
    companyMappingStatus?: string;
    employeeMapped?: "ALL" | "MAPPED" | "UNMATCHED";
    dateFrom?: string;
    dateTo?: string;
    q?: string;
  },
) {
  const flag = opts.flag?.trim().toUpperCase() ?? "";
  const state = opts.validationState?.trim().toUpperCase() ?? "";
  const companyStatus = opts.companyMappingStatus?.trim().toUpperCase() ?? "";
  const q = opts.q?.trim().toLowerCase() ?? "";
  return rows.filter((row) => {
    if (opts.dateFrom && (row.attendanceDate ?? "") < opts.dateFrom) return false;
    if (opts.dateTo && (row.attendanceDate ?? "") > opts.dateTo) return false;
    if (state && state !== "ALL" && row.validationState !== state) return false;
    if (companyStatus && companyStatus !== "ALL" && row.companyMappingStatus !== companyStatus) {
      return false;
    }
    if (opts.employeeMapped === "MAPPED" && !row.hrEmployeeId) return false;
    if (opts.employeeMapped === "UNMATCHED" && row.hrEmployeeId) return false;
    if (flag && flag !== "ALL") {
      if (flag === "MISSING_OUT" && !row.reviewFlags.includes("MISSING_OUT")) return false;
      if (flag === "SE_MARKER" && !row.reviewFlags.includes("SE_MARKER")) return false;
      if (flag === "AMBIGUOUS_PUNCH_TOKEN" && !row.reviewFlags.includes("AMBIGUOUS_PUNCH_TOKEN")) {
        return false;
      }
      if (flag === "BLOCKED_MAPPING" && row.validationState !== "BLOCKED_MAPPING") return false;
      if (flag === "COMPANY_UNMAPPED" && !row.reviewFlags.includes("COMPANY_UNMAPPED")) return false;
    }
    if (!q) return true;
    return (
      row.vendorEmployeeCode.toLowerCase().includes(q) ||
      (row.vendorCompany ?? "").toLowerCase().includes(q) ||
      (row.vendorStatus ?? "").toLowerCase().includes(q) ||
      (row.vendorDepartment ?? "").toLowerCase().includes(q)
    );
  });
}

export function buildExtractedPunchInserts(opts: {
  institutionId: string;
  importBatchId: string;
  sourceSystem: HrAttendanceSourceSystem;
  rows: HrDailySummaryImportRow[];
  summaryIdByHash: Map<string, string>;
}) {
  const inserts: Array<{
    institution_id: string;
    import_batch_id: string;
    source_system: HrAttendanceSourceSystem;
    device_code: string | null;
    vendor_employee_code: string;
    hr_employee_id: string | null;
    punched_at_raw: string;
    punched_at: string;
    punch_direction: "IN" | "OUT";
    source_record_id: string;
    content_hash: string;
    validation_state: "ACCEPTED";
    daily_summary_id: string | null;
    extraction_method: "VERIFIED_PUNCH_RECORDS";
  }> = [];

  for (const row of opts.rows) {
    if (row.validationState !== "ACCEPTED" && row.validationState !== "NEEDS_REVIEW") continue;
    if (!row.hrEmployeeId) continue;
    row.extractablePunches.forEach((punch, index) => {
      inserts.push({
        institution_id: opts.institutionId,
        import_batch_id: opts.importBatchId,
        source_system: opts.sourceSystem,
        device_code: row.deviceRaw,
        vendor_employee_code: row.vendorEmployeeCode,
        hr_employee_id: row.hrEmployeeId,
        punched_at_raw: punch.punchedAtRaw,
        punched_at: punch.punchedAt.toISOString(),
        punch_direction: punch.direction,
        source_record_id: `daily-summary:${row.summaryContentHash}:${index}`,
        content_hash: punch.contentHash,
        validation_state: "ACCEPTED",
        daily_summary_id: opts.summaryIdByHash.get(row.summaryContentHash) ?? null,
        extraction_method: "VERIFIED_PUNCH_RECORDS",
      });
    });
  }
  return inserts;
}

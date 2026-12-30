import { AppError } from "@/lib/errors/app-error";
import {
  IMPORT_FILE_ALLOWED_EXT,
  IMPORT_FILE_MAX_BYTES,
  IMPORT_FILE_MAX_ROWS,
  importFileMaxMbLabel,
} from "@/lib/imports/import-file-limits";
import {
  applyImportColumnMapping,
  suggestImportColumnMapping,
  type ImportColumnMapping,
} from "@/lib/admissions/import-column-mapping";

export { IMPORT_FILE_MAX_BYTES, IMPORT_FILE_MAX_ROWS } from "@/lib/imports/import-file-limits";

const MAX_BYTES = IMPORT_FILE_MAX_BYTES;
const MAX_ROWS = IMPORT_FILE_MAX_ROWS;
const ALLOWED_EXT = IMPORT_FILE_ALLOWED_EXT;

/** Blank lines are dropped, but still counted, so each row keeps its spreadsheet row number. */
function splitCsvMatrix(text: string): { matrix: string[][]; rowNumbers: number[] } {
  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  let sheetRow = 0;
  const keepRow = (cells: string[]) => {
    sheetRow += 1;
    if (!cells.some((cell) => cell.trim().length > 0)) return;
    rows.push(cells);
    rowNumbers.push(sheetRow);
  };
  let current = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    const next = text[i + 1];
    if (char === '"' && inQuotes && next === '"') {
      current += '"';
      i += 1;
      continue;
    }
    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (char === "," && !inQuotes) {
      row.push(current);
      current = "";
      continue;
    }
    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(current);
      keepRow(row);
      row = [];
      current = "";
      continue;
    }
    current += char;
  }
  if (current.length > 0 || row.length > 0) {
    row.push(current);
    keepRow(row);
  }
  return { matrix: rows, rowNumbers };
}

/**
 * Builds keyed rows from a cell matrix. Blank header cells are skipped
 * without shifting the remaining columns, and fully blank rows are dropped.
 */
function matrixToRows(
  matrix: Array<Array<string | number | null | undefined>>,
  maxRows: number = MAX_ROWS,
  sheetRowNumber: (matrixIndex: number) => number = (matrixIndex) => matrixIndex + 1,
) {
  const headerRow = (matrix[0] ?? []).map((cell) => String(cell ?? "").trim());
  const columns = headerRow
    .map((header, index) => ({ header, index }))
    .filter((column) => column.header.length > 0);
  const dataRows = matrix
    .map((cells, index) => ({ cells, rowNumber: sheetRowNumber(index) }))
    .slice(1)
    .filter(({ cells }) => cells.some((cell) => String(cell ?? "").trim().length > 0));
  const keptRows = dataRows.slice(0, maxRows);
  const rows = keptRows.map(({ cells }) => {
    const next: Record<string, string> = {};
    for (const { header, index } of columns) {
      next[header] = String(cells[index] ?? "").trim();
    }
    return next;
  });
  return {
    headers: columns.map((column) => column.header),
    rows,
    rowNumbers: keptRows.map((row) => row.rowNumber),
    totalRows: dataRows.length,
    truncated: dataRows.length > maxRows,
  };
}

async function readWorkbookRows(
  file: File,
  limits: { maxBytes?: number; maxRows?: number } = {},
): Promise<{
  headers: string[];
  rows: Record<string, string>[];
  /** Row number of each entry of `rows` in the source sheet. */
  rowNumbers: number[];
  totalRows: number;
  truncated: boolean;
}> {
  const maxBytes = limits.maxBytes ?? MAX_BYTES;
  const maxRows = limits.maxRows ?? MAX_ROWS;
  if (file.size > maxBytes) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Import files must be ${importFileMaxMbLabel(maxBytes)} or smaller.`,
    );
  }
  const name = file.name.toLowerCase();
  if (!ALLOWED_EXT.some((ext) => name.endsWith(ext))) {
    throw new AppError("VALIDATION_ERROR", "Upload a CSV, XLS, or XLSX file.");
  }
  const type = file.type;
  const allowedTypes = [
    "text/csv",
    "application/csv",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/octet-stream",
    ...(name.endsWith(".csv") ? ["text/plain"] : []),
  ];
  if (type && !allowedTypes.includes(type)) {
    throw new AppError("VALIDATION_ERROR", "Unsupported file type.");
  }

  if (name.endsWith(".csv")) {
    const text = await file.text();
    const { matrix, rowNumbers } = splitCsvMatrix(text.replace(/^\uFEFF/, ""));
    return matrixToRows(matrix, maxRows, (index) => rowNumbers[index] ?? index + 1);
  }

  const XLSX = await import("xlsx");
  const buffer = new Uint8Array(await file.arrayBuffer());
  const workbook = XLSX.read(buffer, { type: "array", cellFormula: false, cellHTML: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return { headers: [], rows: [], rowNumbers: [], totalRows: 0, truncated: false };
  const matrix = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
    header: 1,
    defval: "",
    raw: false,
    blankrows: true,
  }) as unknown as Array<Array<string | number | null>>;
  // The used range may start below row 1.
  const firstSheetRow = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]).s.r : 0;
  return matrixToRows(matrix, maxRows, (index) => firstSheetRow + index + 1);
}

function assertWithinRowLimit(
  totalRows: number,
  truncated: boolean,
  reject: boolean,
  maxRows: number = MAX_ROWS,
) {
  if (reject && truncated) {
    throw new AppError(
      "VALIDATION_ERROR",
      `This file has ${totalRows} data rows. Import at most ${maxRows.toLocaleString()} rows per file — split the file and import each part.`,
    );
  }
}

/** Inspect file: original headers + raw rows (for mapping UI). */
export async function inspectImportFile(
  file: File,
  options: { rejectOverLimit?: boolean; maxBytes?: number; maxRows?: number } = {},
) {
  const maxRows = options.maxRows ?? MAX_ROWS;
  const { headers, rows, totalRows, truncated } = await readWorkbookRows(file, options);
  assertWithinRowLimit(totalRows, truncated, options.rejectOverLimit === true, maxRows);
  return {
    headers,
    rows,
    totalRows,
    truncated,
    suggestedMapping: suggestImportColumnMapping(headers),
  };
}

/**
 * Parse import file into canonical ISSM keys.
 * When `columnMapping` is provided, interactive mapping is applied.
 * Otherwise alias auto-mapping is used (backward compatible).
 */
export async function parseImportFile(
  file: File,
  options: {
    columnMapping?: ImportColumnMapping | null;
    rejectOverLimit?: boolean;
    maxBytes?: number;
    maxRows?: number;
  } = {},
) {
  const maxRows = options.maxRows ?? MAX_ROWS;
  const { rows, totalRows, truncated } = await readWorkbookRows(file, options);
  assertWithinRowLimit(totalRows, truncated, options.rejectOverLimit === true, maxRows);
  if (options.columnMapping && Object.keys(options.columnMapping).length > 0) {
    return rows.map((row) => applyImportColumnMapping(row, options.columnMapping!));
  }
  // Legacy path: normalize keys + aliases.
  return rows.map(toCanonicalRow);
}

/** Same rows as `parseImportFile`, each with its source sheet row number. Never truncates. */
export async function parseImportFileWithRowNumbers(file: File) {
  const { rows, rowNumbers, totalRows, truncated } = await readWorkbookRows(file);
  assertWithinRowLimit(totalRows, truncated, true);
  return rows.map((row, index) => ({
    rowNumber: rowNumbers[index]!,
    values: toCanonicalRow(row),
  }));
}

function toCanonicalRow(row: Record<string, string>): Record<string, string> {
  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    normalized[normalizeKey(key)] = value;
  }
  return applyHeaderAliases(normalized);
}

export function listImportFileHeaders(file: File) {
  return inspectImportFile(file).then((result) => result.headers);
}

/** Map common vendor spreadsheet headers onto canonical ISSM import fields. */
function applyHeaderAliases(row: Record<string, string>): Record<string, string> {
  const aliases: Record<string, string> = {
    name: "student_name",
    student_name: "student_name",
    full_name: "student_name",
    phone: "mobile",
    phone_number: "mobile",
    mobile_number: "mobile",
    mobile_no: "mobile",
    contact: "mobile",
    email_id: "email",
    email_address: "email",
    course: "programme_code",
    programme: "programme_code",
    program: "programme_code",
    program_code: "programme_code",
    source_name: "source",
    lead_source: "source",
  };
  const out: Record<string, string> = { ...row };
  for (const [from, to] of Object.entries(aliases)) {
    if (out[to]) continue;
    if (out[from]) out[to] = out[from];
  }
  return out;
}

function normalizeKey(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

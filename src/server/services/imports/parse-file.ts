import { AppError } from "@/lib/errors/app-error";
import {
  applyImportColumnMapping,
  suggestImportColumnMapping,
  type ImportColumnMapping,
} from "@/lib/admissions/import-column-mapping";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 2000;
const ALLOWED_EXT = [".csv", ".xlsx", ".xls"];

function splitCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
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
      if (row.some((cell) => cell.trim().length > 0)) rows.push(row);
      row = [];
      current = "";
      continue;
    }
    current += char;
  }
  if (current.length > 0 || row.length > 0) {
    row.push(current);
    if (row.some((cell) => cell.trim().length > 0)) rows.push(row);
  }
  return rows;
}

async function readWorkbookRows(file: File): Promise<{
  headers: string[];
  rows: Record<string, string>[];
}> {
  if (file.size > MAX_BYTES) {
    throw new AppError("VALIDATION_ERROR", "Import files must be 2 MB or smaller.");
  }
  const name = file.name.toLowerCase();
  if (!ALLOWED_EXT.some((ext) => name.endsWith(ext))) {
    throw new AppError("VALIDATION_ERROR", "Upload a CSV, XLS, or XLSX file.");
  }
  const type = file.type;
  if (
    type &&
    ![
      "text/csv",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/octet-stream",
    ].includes(type)
  ) {
    throw new AppError("VALIDATION_ERROR", "Unsupported file type.");
  }

  if (name.endsWith(".csv")) {
    const text = await file.text();
    const matrix = splitCsvMatrix(text);
    if (matrix.length === 0) return { headers: [], rows: [] };
    const headerRow = (matrix[0] ?? []).map((cell) => String(cell ?? "").trim());
    const headers = headerRow.filter((h) => h.length > 0);
    const rows = matrix.slice(1, MAX_ROWS + 1).map((cells) => {
      const next: Record<string, string> = {};
      headers.forEach((header, idx) => {
        next[header] = String(cells[idx] ?? "").trim();
      });
      return next;
    });
    return { headers, rows };
  }

  const XLSX = await import("xlsx");
  const buffer = new Uint8Array(await file.arrayBuffer());
  const workbook = XLSX.read(buffer, { type: "array", cellFormula: false, cellHTML: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return { headers: [], rows: [] };
  const matrix = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
    header: 1,
    defval: "",
    raw: false,
  }) as unknown as Array<Array<string | number | null>>;
  if (matrix.length === 0) return { headers: [], rows: [] };
  const headerRow = (matrix[0] ?? []).map((cell) => String(cell ?? "").trim());
  const headers = headerRow.filter((h) => h.length > 0);
  const rows = matrix.slice(1, MAX_ROWS + 1).map((cells) => {
    const next: Record<string, string> = {};
    headers.forEach((header, idx) => {
      next[header] = String(cells[idx] ?? "").trim();
    });
    return next;
  });
  return { headers, rows };
}

/** Inspect file: original headers + raw rows (for mapping UI). */
export async function inspectImportFile(file: File) {
  const { headers, rows } = await readWorkbookRows(file);
  return {
    headers,
    rows,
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
  options: { columnMapping?: ImportColumnMapping | null } = {},
) {
  const { headers, rows } = await readWorkbookRows(file);
  if (options.columnMapping && Object.keys(options.columnMapping).length > 0) {
    return rows.map((row) => applyImportColumnMapping(row, options.columnMapping!));
  }
  // Legacy path: normalize keys + aliases.
  return rows.map((row) => {
    const normalized: Record<string, string> = {};
    for (const [key, value] of Object.entries(row)) {
      normalized[normalizeKey(key)] = value;
    }
    return applyHeaderAliases(normalized);
  });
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

/**
 * Client-side header inspect for the Import Leads wizard.
 * Avoids a second full-file upload before preview; preview still goes through the server.
 */

import {
  ADMISSIONS_IMPORT_FILE_MAX_BYTES,
  ADMISSIONS_IMPORT_FILE_MAX_ROWS,
  IMPORT_FILE_ALLOWED_EXT,
  admissionsImportFileMaxMbLabel,
} from "@/lib/imports/import-file-limits";
import {
  suggestImportColumnMapping,
  type ImportColumnMapping,
} from "@/lib/admissions/import-column-mapping";

export type LeadImportLocalInspectResult = {
  headers: string[];
  suggestedMapping: ImportColumnMapping;
  totalRows: number;
  sampleRows: Record<string, string>[];
};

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

function matrixToInspect(matrix: Array<Array<string | number | null | undefined>>) {
  const headerRow = (matrix[0] ?? []).map((cell) => String(cell ?? "").trim());
  const columns = headerRow
    .map((header, index) => ({ header, index }))
    .filter((column) => column.header.length > 0);
  const dataRows = matrix
    .slice(1)
    .filter((cells) => cells.some((cell) => String(cell ?? "").trim().length > 0));
  if (dataRows.length > ADMISSIONS_IMPORT_FILE_MAX_ROWS) {
    throw new Error(
      `This file has ${dataRows.length} data rows. Import at most ${ADMISSIONS_IMPORT_FILE_MAX_ROWS.toLocaleString()} rows per file — split the file and import each part.`,
    );
  }
  const sampleRows = dataRows.slice(0, 3).map((cells) => {
    const next: Record<string, string> = {};
    for (const { header, index } of columns) {
      next[header] = String(cells[index] ?? "").trim();
    }
    return next;
  });
  return {
    headers: columns.map((column) => column.header),
    totalRows: dataRows.length,
    sampleRows,
  };
}

/** Read headers + row count locally. Does not upload. */
export async function inspectLeadImportFileLocally(
  file: File,
): Promise<LeadImportLocalInspectResult> {
  if (!file || file.size === 0) {
    throw new Error("Choose a CSV, XLS, or XLSX file to upload.");
  }
  if (file.size > ADMISSIONS_IMPORT_FILE_MAX_BYTES) {
    throw new Error(`Import files must be ${admissionsImportFileMaxMbLabel()} or smaller.`);
  }
  const name = file.name.toLowerCase();
  if (!IMPORT_FILE_ALLOWED_EXT.some((ext) => name.endsWith(ext))) {
    throw new Error("Upload a CSV, XLS, or XLSX file.");
  }

  let matrix: Array<Array<string | number | null | undefined>>;
  if (name.endsWith(".csv")) {
    const text = await file.text();
    matrix = splitCsvMatrix(text.replace(/^\uFEFF/, ""));
  } else {
    const XLSX = await import("xlsx");
    const buffer = new Uint8Array(await file.arrayBuffer());
    const workbook = XLSX.read(buffer, {
      type: "array",
      cellFormula: false,
      cellHTML: false,
    });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) {
      return { headers: [], suggestedMapping: {}, totalRows: 0, sampleRows: [] };
    }
    matrix = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
      header: 1,
      defval: "",
      raw: false,
    }) as unknown as Array<Array<string | number | null>>;
  }

  const inspected = matrixToInspect(matrix);
  return {
    headers: inspected.headers,
    suggestedMapping: suggestImportColumnMapping(inspected.headers),
    totalRows: inspected.totalRows,
    sampleRows: inspected.sampleRows,
  };
}

import * as XLSX from "xlsx";
import { assertSpreadsheetCells, suggestColumnMapping } from "@/lib/placement/student-dataset";

export function detectPlacementHeaderIndex(rows: string[][]) {
  let bestIndex = 0;
  let bestScore = -1;
  const limit = Math.min(rows.length, 25);
  for (let index = 0; index < limit; index += 1) {
    const score = Object.keys(suggestColumnMapping(rows[index] ?? [])).length;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  }
  return bestScore > 0 ? bestIndex : 0;
}

export function parsePlacementSpreadsheet(fileName: string, bytes: Uint8Array) {
  const name = fileName.trim().toLowerCase();
  if (name.endsWith(".xlsm") || name.endsWith(".xls") || name.endsWith(".xlsb")) {
    throw new Error("UNSUPPORTED");
  }
  if (!name.endsWith(".xlsx") && !name.endsWith(".csv")) {
    throw new Error("UNSUPPORTED");
  }
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, {
      type: "array",
      cellHTML: false,
      bookVBA: false,
    });
  } catch {
    throw new Error("CORRUPT");
  }
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error("CORRUPT");
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) throw new Error("CORRUPT");
  for (const cell of Object.values(sheet)) {
    if (cell && typeof cell === "object" && "f" in cell && cell.f) {
      throw new Error("FORMULA");
    }
  }
  const matrix = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
    header: 1,
    raw: false,
    defval: "",
    blankrows: true,
  });
  const rows = matrix.map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? "").trim()) : [],
  );
  assertSpreadsheetCells(rows);
  const headerIndex = detectPlacementHeaderIndex(rows);
  const headers = rows[headerIndex] ?? [];
  if (headers.length === 0 || headers.every((cell) => cell.length === 0)) {
    throw new Error("CORRUPT");
  }
  const data = rows.slice(headerIndex + 1).filter((row) => row.some((cell) => cell.length > 0));
  return { headers, rows: data };
}

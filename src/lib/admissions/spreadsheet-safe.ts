/**
 * Spreadsheet export safety for Admissions reports.
 *
 * Excel treats cells that start with = + - @ (and some control prefixes) as
 * formulas. Mobile numbers are stored as text so leading zeros and country
 * prefixes are preserved.
 */

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function sanitizeSpreadsheetText(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (!text) return "";
  return FORMULA_PREFIX.test(text) ? `'${text}` : text;
}

export function spreadsheetMobileText(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  if (!text) return "";
  return sanitizeSpreadsheetText(text);
}

export function sanitizeSpreadsheetCell(value: unknown): string | number | boolean {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean") return value;
  return sanitizeSpreadsheetText(value);
}

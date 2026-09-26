import { parseCsv } from "@/lib/imports/csv";
import { AppError } from "@/lib/errors/app-error";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 2000;
const ALLOWED_EXT = [".csv", ".xlsx", ".xls"];

export async function parseImportFile(file: File) {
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
    const rows = parseCsv(text).slice(0, MAX_ROWS);
    return rows.map(applyHeaderAliases);
  }

  const XLSX = await import("xlsx");
  const buffer = new Uint8Array(await file.arrayBuffer());
  const workbook = XLSX.read(buffer, { type: "array", cellFormula: false, cellHTML: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return [];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "", raw: false });
  return raw.slice(0, MAX_ROWS).map((row) => {
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(row)) {
      next[normalizeKey(key)] = String(value ?? "").trim();
    }
    return applyHeaderAliases(next);
  });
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

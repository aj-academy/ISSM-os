/**
 * Pure helpers for bulk application import (CSV text / XLSX matrix).
 * No server-only imports so the same rules are usable from UI and tests.
 */

export const MAX_APPLICATION_IMPORT_ROWS = 2000;

export type ImportRowInput = {
  /** 1-based spreadsheet row number (header is row 1). */
  rowNumber: number;
  firstName: string;
  lastName: string;
  mobile: string;
  email: string | null;
  offeringId: string;
  offeringCode: string;
  programmeCode: string;
};

export type ParsedImportMatrix =
  | { ok: true; rows: ImportRowInput[] }
  | { ok: false; message: string };

type CanonicalHeader =
  | "first_name"
  | "last_name"
  | "name"
  | "mobile"
  | "email"
  | "programme_code"
  | "offering_code"
  | "offering_id";

const HEADER_ALIASES: Record<string, CanonicalHeader> = {
  first_name: "first_name",
  firstname: "first_name",
  given_name: "first_name",
  last_name: "last_name",
  lastname: "last_name",
  surname: "last_name",
  family_name: "last_name",
  name: "name",
  full_name: "name",
  fullname: "name",
  student_name: "name",
  applicant_name: "name",
  mobile: "mobile",
  mobile_number: "mobile",
  mobile_no: "mobile",
  phone: "mobile",
  phone_number: "mobile",
  email: "email",
  email_address: "email",
  e_mail: "email",
  programme_code: "programme_code",
  program_code: "programme_code",
  offering_code: "offering_code",
  offering_id: "offering_id",
};

export function normalizeImportHeader(header: string): string {
  return String(header ?? "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** Name-only rows: first token = first name, remainder = last name. */
export function splitImportName(name: string): { firstName: string; lastName: string } {
  const parts = String(name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(" ") };
}

/** RFC-4180 style CSV parser (quoted fields, escaped quotes, embedded newlines). */
export function parseCsvText(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  const pushCell = () => {
    row.push(cell.trim());
    cell = "";
  };
  const pushRow = () => {
    pushCell();
    if (row.some((value) => value !== "")) rows.push(row);
    else rows.push([]);
    row = [];
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      pushCell();
    } else if (ch === "\n") {
      pushRow();
    } else if (ch === "\r") {
      if (input[i + 1] === "\n") i += 1;
      pushRow();
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) pushRow();

  // Keep original row positions (blank lines stay as empty arrays); trim trailing blanks.
  while (rows.length > 0 && rows[rows.length - 1]!.length === 0) rows.pop();
  return rows;
}

/** Coerces untrusted JSON (XLSX matrix from the client) into a string matrix. */
export function coerceImportMatrix(value: unknown): string[][] | null {
  if (!Array.isArray(value)) return null;
  if (value.length > MAX_APPLICATION_IMPORT_ROWS + 1) return null;
  const out: string[][] = [];
  for (const row of value) {
    if (!Array.isArray(row)) return null;
    if (row.length > 64) return null;
    out.push(
      row.map((cell) => (cell === null || cell === undefined ? "" : String(cell).trim())),
    );
  }
  return out;
}

export function parseImportMatrix(matrix: string[][]): ParsedImportMatrix {
  const headerRowIndex = matrix.findIndex((row) => row.some((cell) => cell.trim() !== ""));
  if (headerRowIndex < 0) return { ok: false, message: "The file has no rows." };

  const headers = matrix[headerRowIndex]!.map(normalizeImportHeader);
  const idx: Partial<Record<CanonicalHeader, number>> = {};
  headers.forEach((header, column) => {
    const canonical = HEADER_ALIASES[header];
    if (canonical && idx[canonical] === undefined) idx[canonical] = column;
  });

  const hasSplitName = idx.first_name !== undefined && idx.last_name !== undefined;
  const hasName = idx.name !== undefined;
  if (!hasSplitName && !hasName) {
    return {
      ok: false,
      message: "Include name (or first_name and last_name) columns.",
    };
  }
  if (idx.mobile === undefined) {
    return { ok: false, message: "Include a mobile column." };
  }
  if (
    idx.offering_id === undefined &&
    idx.offering_code === undefined &&
    idx.programme_code === undefined
  ) {
    return {
      ok: false,
      message: "Include at least one of: offering_id, offering_code, programme_code.",
    };
  }

  const cellAt = (cells: string[], key: CanonicalHeader) => {
    const column = idx[key];
    return column === undefined ? "" : (cells[column] ?? "").trim();
  };

  const rows: ImportRowInput[] = [];
  for (let i = headerRowIndex + 1; i < matrix.length; i += 1) {
    const cells = matrix[i]!;
    if (!cells.some((cell) => cell.trim() !== "")) continue;

    let firstName = cellAt(cells, "first_name");
    let lastName = cellAt(cells, "last_name");
    if (!firstName || !lastName) {
      const split = splitImportName(cellAt(cells, "name"));
      firstName = firstName || split.firstName;
      lastName = lastName || split.lastName;
    }

    rows.push({
      rowNumber: i + 1,
      firstName,
      lastName,
      mobile: cellAt(cells, "mobile"),
      email: cellAt(cells, "email") || null,
      offeringId: cellAt(cells, "offering_id"),
      offeringCode: cellAt(cells, "offering_code"),
      programmeCode: cellAt(cells, "programme_code"),
    });
  }

  if (rows.length === 0) return { ok: false, message: "The file has no data rows." };
  if (rows.length > MAX_APPLICATION_IMPORT_ROWS) {
    return {
      ok: false,
      message: `Imports are limited to ${MAX_APPLICATION_IMPORT_ROWS} rows per file.`,
    };
  }
  return { ok: true, rows };
}

/**
 * applicants.email is NOT NULL, so rows without email get a clearly synthetic
 * address (reserved .invalid TLD) and are flagged NEEDS_REVIEW.
 */
export function placeholderApplicantEmail(mobile: string): string {
  const digits = mobile.replace(/[^0-9a-z]/gi, "").toLowerCase() || "unknown";
  return `no-email-${digits}@pending-email.issm.invalid`;
}

export function isPlaceholderApplicantEmail(email: string | null | undefined): boolean {
  return Boolean(email && /@pending-email\.issm\.invalid$/i.test(email));
}

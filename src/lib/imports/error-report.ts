import { toCsv } from "@/lib/imports/csv";

export type ImportErrorRow = {
  rowNumber: number;
  status: string;
  identifier?: string | null;
  name?: string | null;
  email?: string | null;
  errors: string[];
};

export function buildImportErrorCsv(rows: ImportErrorRow[]) {
  return toCsv(
    ["row_number", "status", "identifier", "name", "email", "errors"],
    rows.map((row) => [
      String(row.rowNumber),
      row.status,
      row.identifier ?? "",
      row.name ?? "",
      row.email ?? "",
      row.errors.join("; "),
    ]),
  );
}

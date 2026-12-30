import { toCsv } from "@/lib/imports/csv";

export type ImportErrorRow = {
  rowNumber: number;
  status: string;
  identifier?: string | null;
  name?: string | null;
  email?: string | null;
  errors: string[];
};

/** Values are written as text cells, so spreadsheet formulas in uploaded data never run. */
export async function buildImportErrorXlsx(rows: ImportErrorRow[]): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Import errors", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "Excel row", width: 10 },
    { header: "Status", width: 12 },
    { header: "Register / employee ID", width: 24 },
    { header: "Name", width: 28 },
    { header: "Email", width: 34 },
    { header: "What to fix", width: 80 },
  ];
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) {
    sheet.addRow([
      row.rowNumber,
      row.status,
      row.identifier ?? "",
      row.name ?? "",
      row.email ?? "",
      row.errors.join("; "),
    ]);
  }
  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}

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

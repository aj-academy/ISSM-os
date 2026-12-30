import "server-only";

import { buildImportErrorCsv, buildImportErrorXlsx } from "@/lib/imports/error-report";
import { IMPORT_ROW_STATUS_LABELS } from "@/lib/imports/import-rows";
import { listUnsuccessfulImportRows } from "@/server/services/imports/job-rows";

export async function exportImportErrors(jobId: string, format: "csv" | "xlsx") {
  const { job, rows } = await listUnsuccessfulImportRows(jobId);
  const report = rows.map((row) => ({
    rowNumber: row.rowNumber,
    status: IMPORT_ROW_STATUS_LABELS[row.status] ?? row.status,
    identifier: row.identifier,
    name: row.name,
    email: row.email,
    errors: row.errors,
  }));
  const basename = `import-errors-${job.type.toLowerCase()}-${job.id.slice(0, 8)}`;
  if (format === "xlsx") {
    return {
      filename: `${basename}.xlsx`,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      body: await buildImportErrorXlsx(report),
    };
  }
  return {
    filename: `${basename}.csv`,
    contentType: "text/csv; charset=utf-8",
    body: buildImportErrorCsv(report),
  };
}

/**
 * Truthful import outcomes.
 *
 * `import_jobs.status` only allows UPLOADED / VALIDATING / PREVIEWED / IMPORTING /
 * COMPLETED / FAILED. COMPLETED_WITH_ERRORS is derived from the stored counts, so
 * historical jobs are reported correctly too and no constraint change is needed.
 */
export const IMPORT_OUTCOMES = [
  "UPLOADED",
  "VALIDATING",
  "PREVIEWED",
  "IMPORTING",
  "COMPLETED",
  "COMPLETED_WITH_ERRORS",
  "FAILED",
] as const;
export type ImportOutcome = (typeof IMPORT_OUTCOMES)[number];

export type ImportCounts = {
  imported_rows: number;
  skipped_rows: number;
  failed_rows: number;
};

export type ImportJobLike = ImportCounts & { status: string };

export const IMPORT_OUTCOME_LABELS: Record<ImportOutcome, string> = {
  UPLOADED: "Uploaded",
  VALIDATING: "Validating",
  PREVIEWED: "Ready for review",
  IMPORTING: "Importing",
  COMPLETED: "Completed",
  COMPLETED_WITH_ERRORS: "Completed with errors",
  FAILED: "Failed",
};

/** Status stored once no VALID rows remain. Zero imported rows is never COMPLETED. */
export function finalImportStatus(counts: {
  imported: number;
  skipped: number;
  failed: number;
}): "COMPLETED" | "FAILED" {
  return counts.imported === 0 && counts.skipped + counts.failed > 0 ? "FAILED" : "COMPLETED";
}

export function deriveImportOutcome(job: ImportJobLike): ImportOutcome {
  if (job.status === "COMPLETED" || job.status === "FAILED") {
    const unsuccessful = job.skipped_rows + job.failed_rows;
    if (job.imported_rows > 0) return unsuccessful > 0 ? "COMPLETED_WITH_ERRORS" : "COMPLETED";
    return unsuccessful > 0 ? "FAILED" : job.status;
  }
  return (IMPORT_OUTCOMES as readonly string[]).includes(job.status)
    ? (job.status as ImportOutcome)
    : "UPLOADED";
}

export function isFinishedImport(job: ImportJobLike): boolean {
  return job.status === "COMPLETED" || job.status === "FAILED";
}

/** Finished jobs with skipped or failed rows can be retried; imported rows are never touched. */
export function canRetryImport(job: ImportJobLike): boolean {
  return isFinishedImport(job) && job.skipped_rows + job.failed_rows > 0;
}

export function importOutcomeMessage(job: ImportJobLike): string {
  const outcome = deriveImportOutcome(job);
  const breakdown = [
    `${job.imported_rows} imported`,
    job.skipped_rows > 0 ? `${job.skipped_rows} skipped due to conflicts` : null,
    job.failed_rows > 0 ? `${job.failed_rows} failed` : null,
  ]
    .filter(Boolean)
    .join(", ");
  switch (outcome) {
    case "COMPLETED":
      return `Import completed: ${breakdown}.`;
    case "COMPLETED_WITH_ERRORS":
      return `Import finished with issues: ${breakdown}.`;
    case "FAILED":
      return job.imported_rows + job.skipped_rows + job.failed_rows === 0
        ? "Import failed. No records were created."
        : `Import failed: ${breakdown}. No records were created.`;
    case "IMPORTING":
      return `Import in progress: ${breakdown}.`;
    default:
      return "Review the rows, then confirm the import.";
  }
}

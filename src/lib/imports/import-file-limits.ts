/** Shared import file ceilings — used by server parse and client preflight. */

export const IMPORT_FILE_MAX_BYTES = 8 * 1024 * 1024;
export const IMPORT_FILE_MAX_ROWS = 5_000;
export const IMPORT_FILE_ALLOWED_EXT = [".csv", ".xlsx", ".xls"] as const;

/** Admissions bulk lead import ceilings (20,000 rows / 25 MB via staging upload). */
export const ADMISSIONS_IMPORT_FILE_MAX_BYTES = 25 * 1024 * 1024;
export const ADMISSIONS_IMPORT_FILE_MAX_ROWS = 20_000;
/**
 * Maximum payload sent directly to the Next.js serverless preview route.
 * Larger files (up to 25 MB) upload directly to private Supabase Storage via signed URL
 * so Vercel's 4.5 MB function payload ceiling is never hit.
 */
export const ADMISSIONS_IMPORT_DIRECT_UPLOAD_MAX_BYTES = 3_500_000;
export const ADMISSIONS_IMPORT_STAGING_BUCKET = "admissions-lead-import-staging";

export function importFileMaxMbLabel(maxBytes: number = IMPORT_FILE_MAX_BYTES) {
  return `${Math.round(maxBytes / (1024 * 1024))} MB`;
}

export function admissionsImportFileMaxMbLabel() {
  return importFileMaxMbLabel(ADMISSIONS_IMPORT_FILE_MAX_BYTES);
}

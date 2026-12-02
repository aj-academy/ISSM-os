/** Shared import file ceilings — used by server parse and client preflight. */

export const IMPORT_FILE_MAX_BYTES = 8 * 1024 * 1024;
export const IMPORT_FILE_MAX_ROWS = 5_000;
export const IMPORT_FILE_ALLOWED_EXT = [".csv", ".xlsx", ".xls"] as const;

export function importFileMaxMbLabel() {
  return `${Math.round(IMPORT_FILE_MAX_BYTES / (1024 * 1024))} MB`;
}

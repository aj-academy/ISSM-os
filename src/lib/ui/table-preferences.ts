/**
 * Non-sensitive table display preferences only.
 * Never persist PII, auth tokens, grants, or tenant records.
 */

import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import { ISSM_DATA_TABLE_PAGE_SIZES } from "@/lib/datatable/initialize-datatable";

const PAGE_SIZE_PREFIX = "issm.table.pageSize.";

function isBrowser() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function isAllowedPageSize(value: number): boolean {
  return (
    Number.isFinite(value) &&
    value >= 1 &&
    value <= MAX_PAGE_SIZE &&
    (ISSM_DATA_TABLE_PAGE_SIZES as readonly number[]).includes(value)
  );
}

export function readTablePageSizePreference(
  tableId: string,
  fallback: number = DEFAULT_PAGE_SIZE,
): number {
  if (!isBrowser()) return fallback;
  const id = tableId.trim();
  if (!id) return fallback;
  try {
    const raw = window.localStorage.getItem(`${PAGE_SIZE_PREFIX}${id}`);
    const parsed = raw == null ? NaN : Number(raw);
    return isAllowedPageSize(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function writeTablePageSizePreference(tableId: string, pageSize: number): void {
  if (!isBrowser()) return;
  const id = tableId.trim();
  if (!id || !isAllowedPageSize(pageSize)) return;
  try {
    window.localStorage.setItem(`${PAGE_SIZE_PREFIX}${id}`, String(pageSize));
  } catch {
    // Quota / private mode — preferences are optional.
  }
}

/** Keys allowed in localStorage for table UX. Used by security regression tests. */
export const TABLE_PREFERENCE_STORAGE_PREFIXES = [PAGE_SIZE_PREFIX] as const;

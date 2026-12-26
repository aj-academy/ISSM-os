import { isLocalhostAppUrl } from "@/lib/env/app-url";

/** Stable prefix for in-memory local preview rows (never persisted). */
export const LOCAL_DEMO_ID_PREFIX = "local-demo-";

export { LOCAL_DEMO_BANNER } from "@/lib/academic/marks-demo-board-public";

/**
 * Local-only demo/preview gate for Academics features that must never write to
 * shared QA/Prod storage when the schema is incomplete.
 *
 * True only when NODE_ENV is not production AND either ISSM_LOCAL_DEMO=1 or the
 * configured app URL is localhost.
 */
export function isLocalDemoPreviewEnabled(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  if (process.env.VERCEL_ENV === "production") return false;
  if (process.env.ISSM_LOCAL_DEMO === "1") return true;
  return isLocalhostAppUrl();
}

export function isLocalDemoRecordId(id: string | null | undefined): boolean {
  return String(id ?? "")
    .trim()
    .toLowerCase()
    .startsWith(LOCAL_DEMO_ID_PREFIX);
}

export function localDemoRecordId(suffix: string): string {
  const cleaned = String(suffix ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${LOCAL_DEMO_ID_PREFIX}${cleaned || "row"}`;
}

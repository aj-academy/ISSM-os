import "server-only";

import fs from "node:fs";
import path from "node:path";

const MARK_FILE =
  process.env.ISSM_PERF_MARK_FILE ||
  "D:\\ISSM ADMISSION\\ISSM-PERFORMANCE-ROOTCAUSE-2026-11-12\\evidence\\server-marks.jsonl";

/**
 * Append a local QA timing mark (never cross-user cache; file is local evidence only).
 * No-op outside explicit ISSM_PERF_MARK_FILE / default path writable environments.
 */
export function recordPerfMark(scope: string, label: string, durationMs: number) {
  try {
    const dir = path.dirname(MARK_FILE);
    fs.mkdirSync(dir, { recursive: true });
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      scope,
      label,
      ms: Math.max(0, Math.round(durationMs)),
      pid: process.pid,
    });
    fs.appendFileSync(MARK_FILE, `${line}\n`, "utf8");
  } catch {
    /* ignore — never break requests for timing */
  }
}

export async function markServerTiming(name: string, durationMs: number, description?: string) {
  recordPerfMark(description || "server", name, durationMs);
}

export async function timedAsync<T>(
  label: string,
  work: PromiseLike<T>,
): Promise<{ value: T; ms: number; label: string }> {
  const t0 = Date.now();
  const value = await work;
  return { value, ms: Date.now() - t0, label };
}
